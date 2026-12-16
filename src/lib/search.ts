import "server-only";
import type { Document } from "mongodb";
import { auditFiles, audits } from "@/lib/audits";
import { datasets } from "@/lib/datasets";
import { digitizedDocuments } from "@/lib/documents";
import { editorDocs, plainText } from "@/lib/editor-docs";
import { findings } from "@/lib/findings";
import { SEVERITIES, STATUSES } from "@/lib/findings-meta";
import { listLaws } from "@/lib/legal";
import { library } from "@/lib/library";
import { DOC_TYPES } from "@/lib/pajzs-types";
import { recommendations } from "@/lib/recommendations";
import { REC_STATUSES } from "@/lib/recommendations-meta";
import { fold, looseSource, searchTerms, snippetAround } from "@/lib/smart-text";
import { tenders } from "@/lib/tenders";
import { TENDER_STATUS } from "@/lib/tenders-shared";
import { translations } from "@/lib/translations";

/** A „Keresés mindenben” találattípusai, a megjelenítés sorrendjében. */
export const SEARCH_KINDS = {
  finding: "Megállapítás",
  recommendation: "Javaslat",
  tender: "Pályázat",
  audit: "Ellenőrzés",
  auditFile: "Ellenőri fájl",
  library: "Dokumentum",
  digitized: "Digitalizált irat",
  dataset: "Adatkészlet",
  translation: "Fordítás",
  editor: "Szerkesztett dokumentum",
  law: "Jogszabály",
} as const;
export type SearchKind = keyof typeof SEARCH_KINDS;

export type SearchHit = {
  kind: SearchKind;
  id: string;
  title: string;
  snippet: string;
  /** Rövid kiegészítő adat (állapot, súlyosság, határidő…). */
  meta?: string;
  /** Az oldal, ahová a találat visz; a digitalizált iratok Pajzs „Iratok” fülén nyílnak (`pajzs:docs`). */
  href: string;
  /** Ha a találat a címben van, előrébb kerül. */
  inTitle: boolean;
};

export type SearchResult = { query: string; terms: string[]; hits: SearchHit[]; counts: Partial<Record<SearchKind, number>>; tookMs: number };

/** Minden keresőszónak elő kell fordulnia a megadott mezők valamelyikében (ékezettől és kis/nagybetűtől függetlenül). */
function filterFor(terms: string[], fields: string[]): Document {
  return { $and: terms.map((term) => ({ $or: fields.map((field) => ({ [field]: { $regex: looseSource(term), $options: "i" } })) })) };
}

const has = (value: string | undefined, terms: string[]) => Boolean(value) && terms.some((term) => fold(value!).includes(fold(term)));

async function safe(job: () => Promise<SearchHit[]>): Promise<SearchHit[]> {
  try {
    return await job();
  } catch (error) {
    console.error("Keresési hiba:", (error as Error).name);
    return [];
  }
}

/**
 * Keresés a belépett felhasználó összes adatában: megállapítások, javaslatok, pályázatok, ellenőrzések, a feltöltött
 * fájlok és dokumentumok teljes szövege, digitalizált iratok, adatkészletek, fordítások, szerkesztett dokumentumok
 * és a figyelt jogszabályok. A keresés a saját adatbázisban fut, külső szolgáltatóhoz semmi nem kerül.
 */
export async function searchEverything(query: string, perKind = 6): Promise<SearchResult> {
  const started = Date.now();
  const terms = searchTerms(query.slice(0, 120));
  if (!terms.length) return { query, terms, hits: [], counts: {}, tookMs: 0 };
  const cut = (text: string) => snippetAround(text, terms);

  const groups = await Promise.all([
    safe(async () =>
      (await (await findings()).find(filterFor(terms, ["title", "description", "evidence", "area", "owner"])).sort({ updatedAt: -1 }).limit(perKind).toArray()).map((doc) => ({
        kind: "finding" as const,
        id: String(doc._id),
        title: doc.title,
        snippet: cut(has(doc.description, terms) || !doc.evidence ? doc.description : doc.evidence),
        meta: [SEVERITIES[doc.severity], STATUSES[doc.status], doc.area, doc.owner && `Felelős: ${doc.owner}`].filter(Boolean).join(" · "),
        href: `/hianyossagok/${doc._id}`,
        inTitle: has(doc.title, terms),
      })),
    ),
    safe(async () =>
      (await (await recommendations()).find(filterFor(terms, ["title", "text", "owner"])).sort({ updatedAt: -1 }).limit(perKind).toArray()).map((doc) => ({
        kind: "recommendation" as const,
        id: String(doc._id),
        title: doc.title,
        snippet: cut(doc.text),
        meta: [REC_STATUSES[doc.status], doc.owner && `Felelős: ${doc.owner}`].filter(Boolean).join(" · "),
        href: `/javaslatok/${doc._id}`,
        inTitle: has(doc.title, terms),
      })),
    ),
    safe(async () =>
      (await (await tenders()).find(filterFor(terms, ["name", "issuer", "note", "owner", "items.title", "items.owner"])).sort({ deadline: -1 }).limit(perKind).toArray()).map((doc) => {
        const item = (doc.items ?? []).find((entry) => has(entry.title, terms));
        return {
          kind: "tender" as const,
          id: String(doc._id),
          title: doc.name,
          snippet: item ? `Melléklet: ${item.title}` : cut(doc.note || doc.issuer || ""),
          meta: [TENDER_STATUS[doc.status]?.label, doc.issuer, `Határidő: ${doc.deadline}`].filter(Boolean).join(" · "),
          href: `/palyazatok/${doc._id}`,
          inTitle: has(doc.name, terms),
        };
      }),
    ),
    safe(async () =>
      (await (await audits()).find(filterFor(terms, ["name", "area", "lead", "notes"])).sort({ createdAt: -1 }).limit(perKind).toArray()).map((doc) => ({
        kind: "audit" as const,
        id: String(doc._id),
        title: doc.name,
        snippet: cut(doc.notes ?? ""),
        meta: [doc.area, doc.lead && `Felelős: ${doc.lead}`].filter(Boolean).join(" · "),
        href: `/ellenori-adatok/${doc._id}`,
        inTitle: has(doc.name, terms),
      })),
    ),
    safe(async () =>
      (await (await auditFiles()).find(filterFor(terms, ["name", "text"]), { projection: { name: 1, text: 1, auditId: 1, kind: 1 } }).sort({ uploadedAt: -1 }).limit(perKind).toArray()).map((doc) => ({
        kind: "auditFile" as const,
        id: String(doc._id),
        title: doc.name,
        snippet: cut(doc.text ?? ""),
        meta: doc.kind === "table" ? "Táblázat" : "Szöveges irat",
        href: `/ellenori-adatok/${doc.auditId}/fajl/${doc._id}`,
        inTitle: has(doc.name, terms),
      })),
    ),
    safe(async () =>
      (await (await library()).find(filterFor(terms, ["name", "text"]), { projection: { name: 1, text: 1, pages: 1, ocr: 1 } }).sort({ uploadedAt: -1 }).limit(perKind).toArray()).map((doc) => ({
        kind: "library" as const,
        id: String(doc._id),
        title: doc.name,
        snippet: cut(doc.text ?? ""),
        meta: [doc.pages && `${doc.pages} oldal`, doc.ocr && "szövegfelismeréssel"].filter(Boolean).join(" · "),
        href: `/dokumentumok/${doc._id}`,
        inTitle: has(doc.name, terms),
      })),
    ),
    safe(async () =>
      (await (await digitizedDocuments()).find(filterFor(terms, ["fileName", "data.title", "data.summary", "data.parties", "data.issues", "data.actionItems"])).sort({ createdAt: -1 }).limit(perKind).toArray()).map((doc) => ({
        kind: "digitized" as const,
        id: String(doc._id),
        title: doc.data.title || doc.fileName,
        snippet: cut([doc.data.summary, ...doc.data.issues, ...doc.data.parties].join(" · ")),
        meta: [DOC_TYPES[doc.data.docType] ?? doc.data.docType, doc.data.date, doc.fileName].filter(Boolean).join(" · "),
        href: "pajzs:docs",
        inTitle: has(doc.data.title, terms) || has(doc.fileName, terms),
      })),
    ),
    safe(async () =>
      (await (await datasets()).find(filterFor(terms, ["name", "fileName", "headers"]), { projection: { name: 1, fileName: 1, headers: 1 } }).sort({ createdAt: -1 }).limit(perKind).toArray()).map((doc) => ({
        kind: "dataset" as const,
        id: String(doc._id),
        title: doc.name,
        snippet: `Oszlopok: ${doc.headers.slice(0, 12).join(", ")}${doc.headers.length > 12 ? " …" : ""}`,
        meta: doc.fileName,
        href: `/adatfeldolgozas/${doc._id}`,
        inTitle: has(doc.name, terms),
      })),
    ),
    safe(async () =>
      (await (await translations()).find(filterFor(terms, ["title", "original", "translated"]), { projection: { title: 1, original: 1, translated: 1, sourceLanguage: 1, targetLanguage: 1 } }).sort({ createdAt: -1 }).limit(perKind).toArray()).map((doc) => ({
        kind: "translation" as const,
        id: String(doc._id),
        title: doc.title,
        snippet: cut(has(doc.translated, terms) ? doc.translated : doc.original),
        meta: `${doc.sourceLanguage} → ${doc.targetLanguage}`,
        href: `/forditas/${doc._id}`,
        inTitle: has(doc.title, terms),
      })),
    ),
    safe(async () =>
      (await (await editorDocs()).find(filterFor(terms, ["title", "html"]), { projection: { title: 1, html: 1, task: 1 } }).sort({ updatedAt: -1 }).limit(perKind * 2).toArray())
        .map((doc) => ({ doc, text: plainText(doc.html) }))
        // A HTML-címkékben (pl. „strong”) lévő egyezés nem találat: a látható szövegben is szerepelnie kell.
        .filter(({ doc, text }) => terms.every((term) => fold(`${doc.title} ${text}`).includes(fold(term))))
        .slice(0, perKind)
        .map(({ doc, text }) => ({
          kind: "editor" as const,
          id: String(doc._id),
          title: doc.title,
          snippet: cut(text),
          meta: doc.task,
          href: `/szerkeszto/${doc._id}`,
          inTitle: has(doc.title, terms),
        })),
    ),
    safe(async () =>
      (await listLaws())
        .filter((law) => terms.every((term) => fold([law.name, law.cite, law.why, law.note, law.summary ?? ""].join(" ")).includes(fold(term))))
        .slice(0, perKind)
        .map((law) => ({
          kind: "law" as const,
          id: law.id,
          title: law.name,
          snippet: cut([law.why, law.note, law.summary ?? ""].filter(Boolean).join(" · ")),
          meta: [law.cite, law.state === "changed" && "változott"].filter(Boolean).join(" · "),
          href: "/jogszabalyok",
          inTitle: has(law.name, terms) || has(law.cite, terms),
        })),
    ),
  ]);

  const hits = groups.flat();
  const counts: Partial<Record<SearchKind, number>> = {};
  for (const hit of hits) counts[hit.kind] = (counts[hit.kind] ?? 0) + 1;
  const order = Object.keys(SEARCH_KINDS);
  hits.sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || order.indexOf(a.kind) - order.indexOf(b.kind));
  return { query, terms, hits, counts, tookMs: Date.now() - started };
}
