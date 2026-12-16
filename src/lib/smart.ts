import "server-only";
import { ObjectId } from "mongodb";
import { auditFiles, audits } from "@/lib/audits";
import { addDays, dayKey } from "@/lib/dates";
import { digitizedDocuments } from "@/lib/documents";
import { findings, isOpen, type FindingDoc } from "@/lib/findings";
import { SEVERITIES, SEVERITY_ORDER, STATUSES, type Severity, type Status } from "@/lib/findings-meta";
import { DAY } from "@/lib/form";
import { BASE_LAWS, listLaws } from "@/lib/legal";
import { library } from "@/lib/library";
import { recommendations } from "@/lib/recommendations";
import { fold, keywordMap, looseSource, shared, similarity } from "@/lib/smart-text";
import { tenders } from "@/lib/tenders";
import { TENDER_STATUS, daysBetween } from "@/lib/tenders-shared";

/**
 * Az „okos” réteg szerveroldali számításai: határidőnaptár, kockázati térkép (területek, öregedés, terhelés,
 * visszatérő hiányosságok) és a megállapítások mellé adott összefüggések. Minden AI nélkül, a saját adatokból készül.
 */

async function safe<T>(job: () => Promise<T>, fallback: T) {
  try {
    return await job();
  } catch (error) {
    console.error("Okos összesítő hiba:", (error as Error).name);
    return fallback;
  }
}

/* ---------- Határidőnaptár ---------- */

export const EVENT_KINDS = {
  finding: { label: "Megállapítás", color: "#fbbf24" },
  recommendation: { label: "Javaslat", color: "#5eead4" },
  tender: { label: "Pályázat", color: "#a78bfa" },
  tenderItem: { label: "Pályázati melléklet", color: "#c4b5fd" },
  law: { label: "Jogszabály", color: "#7dd3fc" },
  document: { label: "Irat", color: "#f9a8d4" },
} as const;
export type EventKind = keyof typeof EVENT_KINDS;

export type CalendarEvent = {
  id: string;
  date: string;
  kind: EventKind;
  title: string;
  detail: string;
  /** Belső oldal, vagy `pajzs:docs` a digitalizált iratokhoz. */
  href: string;
  /** Teljesült (lezárt megállapítás, kész melléklet, beadott pályázat). */
  done: boolean;
  /** Hány nap van hátra (negatív: lejárt). */
  daysLeft: number;
};

const validDay = (value?: string): value is string => Boolean(value && DAY.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)));

/** Minden határidő egy listában: megállapítások, javaslatok, pályázatok és mellékleteik, jogszabályok, iratok. */
export async function loadCalendar(now: Date): Promise<CalendarEvent[]> {
  const today = dayKey(now);
  const [findingDocs, recDocs, tenderDocs, laws, docs] = await Promise.all([
    safe(async () => (await findings()).find({ dueDate: { $exists: true } }, { projection: { title: 1, status: 1, severity: 1, owner: 1, dueDate: 1 } }).limit(5000).toArray(), []),
    safe(async () => (await recommendations()).find({ dueDate: { $exists: true } }, { projection: { title: 1, status: 1, owner: 1, dueDate: 1, findingId: 1 } }).limit(5000).toArray(), []),
    safe(async () => (await tenders()).find({}, { projection: { name: 1, deadline: 1, status: 1, items: 1, issuer: 1 } }).limit(500).toArray(), []),
    safe(() => listLaws(), []),
    safe(async () => (await digitizedDocuments()).find({ "data.deadlines.0": { $exists: true } }, { projection: { fileName: 1, "data.title": 1, "data.deadlines": 1 } }).limit(1000).toArray(), []),
  ]);

  const events: Omit<CalendarEvent, "daysLeft">[] = [];
  const closedFindings = new Set(findingDocs.filter((doc) => doc.status === "lezart").map((doc) => String(doc._id)));

  for (const doc of findingDocs) {
    if (!validDay(doc.dueDate) || doc.status === "javasolt" || doc.status === "elvetett") continue;
    events.push({
      id: `f:${doc._id}`,
      date: doc.dueDate,
      kind: "finding",
      title: doc.title,
      detail: [`${SEVERITIES[doc.severity]} súlyosság`, STATUSES[doc.status], doc.owner && `felelős: ${doc.owner}`].filter(Boolean).join(" · "),
      href: `/hianyossagok/${doc._id}`,
      done: doc.status === "lezart",
    });
  }
  for (const doc of recDocs) {
    if (!validDay(doc.dueDate) || doc.status === "elutasitva") continue;
    events.push({
      id: `r:${doc._id}`,
      date: doc.dueDate,
      kind: "recommendation",
      title: doc.title,
      detail: [doc.status === "jovahagyva" ? "Jóváhagyott intézkedés" : "Tervezet", doc.owner && `felelős: ${doc.owner}`].filter(Boolean).join(" · "),
      href: `/javaslatok/${doc._id}`,
      done: closedFindings.has(String(doc.findingId)),
    });
  }
  for (const doc of tenderDocs) {
    const active = Boolean(TENDER_STATUS[doc.status]?.active);
    if (validDay(doc.deadline)) {
      events.push({
        id: `t:${doc._id}`,
        date: doc.deadline,
        kind: "tender",
        title: doc.name,
        detail: ["Beadási határidő", TENDER_STATUS[doc.status]?.label, doc.issuer].filter(Boolean).join(" · "),
        href: `/palyazatok/${doc._id}`,
        done: !active,
      });
    }
    for (const item of doc.items ?? []) {
      if (!validDay(item.due)) continue;
      events.push({
        id: `ti:${doc._id}:${item.id}`,
        date: item.due,
        kind: "tenderItem",
        title: item.title,
        detail: [doc.name, item.owner && `felelős: ${item.owner}`].filter(Boolean).join(" · "),
        href: `/palyazatok/${doc._id}`,
        done: item.status === "kesz" || !active,
      });
    }
  }
  for (const law of laws) {
    if (!validDay(law.effectiveDate)) continue;
    events.push({ id: `l:${law.id}`, date: law.effectiveDate, kind: "law", title: law.name, detail: ["Hatálybalépés", law.cite, law.note].filter(Boolean).join(" · ").slice(0, 200), href: "/jogszabalyok", done: law.effectiveDate < today });
  }
  for (const doc of docs) {
    doc.data.deadlines.forEach((deadline, index) => {
      if (!validDay(deadline.date)) return;
      events.push({ id: `d:${doc._id}:${index}`, date: deadline.date, kind: "document", title: deadline.label || "Határidő az iratban", detail: doc.data.title || doc.fileName, href: "pajzs:docs", done: false });
    });
  }

  return events.map((event) => ({ ...event, daysLeft: daysBetween(today, event.date) })).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "hu"));
}

/* ---------- Kockázati térkép ---------- */

const WEIGHT: Record<Severity, number> = { kritikus: 10, magas: 6, kozepes: 3, alacsony: 1 };
const NO_AREA = "Nincs megadva";
const NO_OWNER = "Nincs felelős";

export type AreaRisk = {
  area: string;
  /** Nyitott megállapítások súlyosság szerint (kritikus, magas, közepes, alacsony). */
  counts: Record<Severity, number>;
  open: number;
  overdue: number;
  closed: number;
  score: number;
  /** Miért kapta a pontszámot – egy mondatban. */
  why: string;
};

export type Theme = {
  words: string[];
  count: number;
  open: number;
  areas: string[];
  /** A téma lezárás után újra felbukkant: rendszerszintű okra utal. */
  recurred: boolean;
  items: { id: string; title: string; status: Status; severity: Severity; createdAt: string }[];
};

export type RiskMap = {
  today: string;
  total: number;
  open: number;
  overdue: number;
  score: number;
  areas: AreaRisk[];
  aging: { label: string; count: number; severe: number }[];
  oldest: { id: string; title: string; days: number; severity: Severity }[];
  owners: { owner: string; open: number; overdue: number; severe: number }[];
  closure: { closed: number; avgDays: number | null; medianDays: number | null; onTimePct: number | null; withDue: number };
  flow: { label: string; created: number; closed: number }[];
  /** Hány hét alatt fogyna el a nyitott állomány az elmúlt 8 hét ütemében; `null`, ha nem fogy. */
  forecastWeeks: number | null;
  netPerWeek: number;
  themes: Theme[];
  audits: { id: string; name: string; files: number; total: number; open: number; severe: number; closedPct: number }[];
  /** Nyitott megállapítások javaslat, felelős vagy határidő nélkül. */
  gaps: { noRecommendation: number; noOwner: number; noDue: number; noEvidence: number };
};

type Slim = Pick<FindingDoc, "_id" | "title" | "description" | "area" | "severity" | "status" | "owner" | "dueDate" | "auditId" | "evidence" | "createdAt" | "updatedAt" | "history">;

/** A lezárás időpontja a változásnaplóból (az utolsó „→ Lezárt” bejegyzés), ennek híján az utolsó módosítás. */
function closedAt(doc: Slim) {
  const entry = [...(doc.history ?? [])].reverse().find((item) => item.action.endsWith(`→ ${STATUSES.lezart}`));
  return entry?.at ?? doc.updatedAt;
}

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Hasonló megállapítások csoportokba gyűjtése a közös szótövek alapján (mohó, egymenetes csoportosítás). */
function findThemes(docs: Slim[]): Theme[] {
  const sorted = [...docs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const clusters: { docs: Slim[]; words: Map<string, number>; display: Map<string, string> }[] = [];
  for (const doc of sorted) {
    const map = keywordMap(`${doc.title} ${doc.title} ${doc.description}`);
    const mine = new Set(map.keys());
    if (mine.size < 2) continue;
    let best: (typeof clusters)[number] | undefined;
    let bestScore = 0;
    for (const cluster of clusters) {
      // A csoport „magja”: azok a szótövek, amelyek a tagok legalább felében szerepelnek.
      const core = new Set([...cluster.words].filter(([, count]) => count >= cluster.docs.length / 2).map(([word]) => word));
      const common = shared(mine, core).length;
      const score = similarity(mine, core) + (doc.area && cluster.docs.some((item) => item.area === doc.area) ? 0.15 : 0);
      if (common >= 2 && score >= 0.45 && score > bestScore) {
        best = cluster;
        bestScore = score;
      }
    }
    if (!best) {
      best = { docs: [], words: new Map(), display: new Map() };
      clusters.push(best);
    }
    best.docs.push(doc);
    for (const [word, original] of map) {
      best.words.set(word, (best.words.get(word) ?? 0) + 1);
      if (!best.display.has(word)) best.display.set(word, original);
    }
  }

  return clusters
    .filter((cluster) => cluster.docs.length >= 2)
    .map((cluster) => {
      const words = [...cluster.words]
        .filter(([, count]) => count >= 2)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([word]) => cluster.display.get(word) ?? word);
      // Visszatérő: volt már lezárt tag, és annak lezárása után újabb hasonló megállapítás született.
      const recurred = cluster.docs.some((earlier) => earlier.status === "lezart" && cluster.docs.some((later) => later !== earlier && later.createdAt > closedAt(earlier)));
      return {
        words,
        count: cluster.docs.length,
        open: cluster.docs.filter((doc) => isOpen(doc.status)).length,
        areas: [...new Set(cluster.docs.map((doc) => doc.area).filter((area): area is string => Boolean(area)))],
        recurred,
        items: [...cluster.docs]
          .reverse()
          .slice(0, 8)
          .map((doc) => ({ id: String(doc._id), title: doc.title, status: doc.status, severity: doc.severity, createdAt: doc.createdAt.toISOString() })),
      };
    })
    .sort((a, b) => Number(b.recurred) - Number(a.recurred) || b.open - a.open || b.count - a.count)
    .slice(0, 12);
}

export async function loadRiskMap(now: Date): Promise<RiskMap> {
  const today = dayKey(now);
  const [all, recDocs, auditDocs, fileCounts] = await Promise.all([
    safe(
      async () =>
        (await findings())
          .find({ status: { $nin: ["javasolt", "elvetett"] } }, { projection: { title: 1, description: 1, area: 1, severity: 1, status: 1, owner: 1, dueDate: 1, auditId: 1, evidence: 1, createdAt: 1, updatedAt: 1, history: 1 } })
          .limit(5000)
          .toArray() as Promise<Slim[]>,
      [] as Slim[],
    ),
    safe(async () => (await recommendations()).find({ status: { $ne: "elutasitva" } }, { projection: { findingId: 1 } }).limit(5000).toArray(), []),
    safe(async () => (await audits()).find({}, { projection: { name: 1 } }).sort({ createdAt: -1 }).limit(200).toArray(), []),
    safe(async () => (await auditFiles()).aggregate<{ _id: unknown; files: number }>([{ $group: { _id: "$auditId", files: { $sum: 1 } } }]).toArray(), []),
  ]);

  const open = all.filter((doc) => isOpen(doc.status));
  const closed = all.filter((doc) => doc.status === "lezart");
  const isOverdue = (doc: Slim) => Boolean(doc.dueDate && doc.dueDate < today);
  const age = (doc: Slim) => Math.max(0, daysBetween(dayKey(doc.createdAt), today));
  const points = (doc: Slim) => WEIGHT[doc.severity] * (1 + Math.min(age(doc), 180) / 180) * (isOverdue(doc) ? 1.5 : 1);

  /* Területek */
  const byArea = new Map<string, Slim[]>();
  for (const doc of all) byArea.set(doc.area || NO_AREA, [...(byArea.get(doc.area || NO_AREA) ?? []), doc]);
  const areas: AreaRisk[] = [...byArea]
    .map(([area, docs]) => {
      const mine = docs.filter((doc) => isOpen(doc.status));
      const counts = Object.fromEntries(SEVERITY_ORDER.map((severity) => [severity, mine.filter((doc) => doc.severity === severity).length])) as Record<Severity, number>;
      const overdue = mine.filter(isOverdue).length;
      const oldest = mine.reduce((max, doc) => Math.max(max, age(doc)), 0);
      const reasons = [
        counts.kritikus ? `${counts.kritikus} kritikus` : "",
        counts.magas ? `${counts.magas} magas súlyosságú` : "",
        overdue ? `${overdue} lejárt határidejű` : "",
        oldest >= 60 ? `a legrégebbi ${oldest} napja nyitott` : "",
      ].filter(Boolean);
      return {
        area,
        counts,
        open: mine.length,
        overdue,
        closed: docs.filter((doc) => doc.status === "lezart").length,
        score: Math.round(mine.reduce((sum, doc) => sum + points(doc), 0)),
        why: mine.length ? (reasons.length ? reasons.join(", ") : `${mine.length} nyitott, alacsonyabb súlyosságú tétel`) : "minden megállapítás lezárva",
      };
    })
    .sort((a, b) => b.score - a.score || b.open - a.open || a.area.localeCompare(b.area, "hu"));

  /* Öregedés */
  const buckets = [
    { label: "0–30 nap", from: 0, to: 30 },
    { label: "31–60 nap", from: 31, to: 60 },
    { label: "61–90 nap", from: 61, to: 90 },
    { label: "90 nap felett", from: 91, to: Infinity },
  ];
  const aging = buckets.map(({ label, from, to }) => {
    const docs = open.filter((doc) => age(doc) >= from && age(doc) <= to);
    return { label, count: docs.length, severe: docs.filter((doc) => doc.severity === "kritikus" || doc.severity === "magas").length };
  });
  const oldest = [...open]
    .sort((a, b) => age(b) - age(a))
    .slice(0, 5)
    .map((doc) => ({ id: String(doc._id), title: doc.title, days: age(doc), severity: doc.severity }));

  /* Felelősök */
  const byOwner = new Map<string, Slim[]>();
  for (const doc of open) byOwner.set(doc.owner || NO_OWNER, [...(byOwner.get(doc.owner || NO_OWNER) ?? []), doc]);
  const owners = [...byOwner]
    .map(([owner, docs]) => ({ owner, open: docs.length, overdue: docs.filter(isOverdue).length, severe: docs.filter((doc) => doc.severity === "kritikus" || doc.severity === "magas").length }))
    .sort((a, b) => b.overdue - a.overdue || b.open - a.open)
    .slice(0, 12);

  /* Lezárás */
  const closeDays = closed.map((doc) => Math.max(0, daysBetween(dayKey(doc.createdAt), dayKey(closedAt(doc)))));
  const withDue = closed.filter((doc) => doc.dueDate);
  const onTime = withDue.filter((doc) => dayKey(closedAt(doc)) <= doc.dueDate!).length;

  /* Heti áramlás (8 hét) */
  const start = addDays(today, -55);
  const flow = Array.from({ length: 8 }, (_, index) => {
    const from = addDays(start, index * 7);
    const to = addDays(from, 7);
    const within = (date: Date) => {
      const day = dayKey(date);
      return day >= from && day < to;
    };
    return { label: `${Number(from.slice(5, 7))}. ${Number(from.slice(8, 10))}.`, created: all.filter((doc) => within(doc.createdAt)).length, closed: closed.filter((doc) => within(closedAt(doc))).length };
  });
  const netPerWeek = (flow.reduce((sum, week) => sum + week.closed, 0) - flow.reduce((sum, week) => sum + week.created, 0)) / flow.length;

  /* Ellenőrzések */
  const files = new Map(fileCounts.map((item) => [String(item._id), item.files]));
  const auditRows = auditDocs
    .map((audit) => {
      const docs = all.filter((doc) => doc.auditId && String(doc.auditId) === String(audit._id));
      const mine = docs.filter((doc) => isOpen(doc.status));
      return {
        id: String(audit._id),
        name: audit.name,
        files: files.get(String(audit._id)) ?? 0,
        total: docs.length,
        open: mine.length,
        severe: mine.filter((doc) => doc.severity === "kritikus" || doc.severity === "magas").length,
        closedPct: docs.length ? Math.round((docs.filter((doc) => doc.status === "lezart").length / docs.length) * 100) : 0,
      };
    })
    .filter((row) => row.total > 0 || row.files > 0)
    .slice(0, 20);

  const covered = new Set(recDocs.map((rec) => String(rec.findingId)));
  return {
    today,
    total: all.length,
    open: open.length,
    overdue: open.filter(isOverdue).length,
    score: areas.reduce((sum, area) => sum + area.score, 0),
    areas,
    aging,
    oldest,
    owners,
    closure: {
      closed: closed.length,
      avgDays: closeDays.length ? Math.round(closeDays.reduce((sum, value) => sum + value, 0) / closeDays.length) : null,
      medianDays: median(closeDays),
      onTimePct: withDue.length ? Math.round((onTime / withDue.length) * 100) : null,
      withDue: withDue.length,
    },
    flow,
    forecastWeeks: open.length && netPerWeek > 0 ? Math.ceil(open.length / netPerWeek) : null,
    netPerWeek,
    themes: findThemes(all),
    audits: auditRows,
    gaps: {
      noRecommendation: open.filter((doc) => !covered.has(String(doc._id))).length,
      noOwner: open.filter((doc) => !doc.owner).length,
      noDue: open.filter((doc) => !doc.dueDate).length,
      noEvidence: open.filter((doc) => !doc.evidence && (doc.severity === "kritikus" || doc.severity === "magas")).length,
    },
  };
}

/* ---------- Megállapítás-segéd ---------- */

/** Szótövek, amelyek egy-egy figyelt jogszabály témájára utalnak (ékezet nélkül). */
const LAW_HINTS: Record<string, string[]> = {
  mt: ["munkaido", "tulora", "rendkivuli munka", "pihenoido", "szabadsag", "muszak", "beosztas", "munkaszerzod", "munkaugy", "jelenleti", "berszamfejt", "munkaltato", "munkavallalo", "munkakor"],
  szvtv: ["vagyonor", "igazolvany", "szolgalati", "orzes", "vagyonvedel", "formaruha", "kenyszerito", "intezkedes", "orszolgalat", "ornaplo"],
  infotv: ["szemelyes adat", "adatkezel", "adatvedel", "gdpr", "kamera", "hozzajarulas", "erintett", "adattovabbit", "adatfeldolgoz", "torzsadat"],
  kibertv: ["jelszo", "kiberbiztons", "informatikai", "hozzaferes", "naploz", "incidens", "biztonsagi mentes", "nis2", "jogosultsag", "virus", "titkosit"],
  kbt: ["kozbeszerz", "palyazat", "ajanlat", "beszerzes", "ertekhatar", "ajanlatkero", "ajanlattevo"],
  szamvitel: ["szamla", "bizonylat", "leltar", "konyvel", "penztar", "selejtez", "beszamolo", "fokonyv", "afa", "szamvitel", "elszamolas", "kifizetes"],
};

export type QualityCheck = { key: string; label: string; done: boolean; tip: string };

/** A megállapítás teljessége a belső ellenőrzési standardok szerkezete szerint (kritérium – tény – ok – hatás). */
export function qualityChecks(finding: { description: string; evidence?: string; owner?: string; dueDate?: string; area?: string }, hasRecommendation: boolean): QualityCheck[] {
  const text = fold(finding.description);
  return [
    { key: "teny", label: "Tény: részletes leírás", done: finding.description.trim().length >= 80, tip: "Írd le pontosan, mit találtál: mikor, hol, hány tételnél, mekkora értékben." },
    { key: "kriterium", label: "Kritérium: mihez képest eltérés", done: /szerint|eloir|szabalyzat|torveny|rendelet|§|koteles|kotelez|utasitas|szerzodes|elvar|hatarido/.test(text), tip: "Nevezd meg az elvárást: melyik szabályzat, jogszabály, szerződés vagy utasítás írja elő." },
    { key: "ok", label: "Ok: miért történt", done: /mert|miatt|\boka\b|okoz|hianya|hianyaban|nem volt|elmaradt|mulaszt|kovetkezteben/.test(text), tip: "Írd le a kiváltó okot (pl. hiányzó kontroll, tisztázatlan felelősség) – a javaslat erre épül." },
    { key: "hatas", label: "Hatás: kockázat vagy következmény", done: /kockazat|kovetkezmeny|veszely|birsag|\bkar\b|karter|eredmenyez|vezethet|veszteseg|szankcio|felelosseg|visszael/.test(text), tip: "Mondd ki, mi a tét: jogi, pénzügyi, biztonsági vagy reputációs következmény." },
    { key: "bizonyitek", label: "Bizonyíték megadva", done: Boolean(finding.evidence?.trim()), tip: "Add meg, mi támasztja alá: idézet, bizonylatszám, a fájl és a sor helye." },
    { key: "terulet", label: "Terület megadva", done: Boolean(finding.area), tip: "A terület megadásával a megállapítás megjelenik a kockázati térképen." },
    { key: "felelos", label: "Felelős kijelölve", done: Boolean(finding.owner), tip: "Felelős nélkül az intézkedés nem kérhető számon." },
    { key: "hatarido", label: "Határidő kitűzve", done: Boolean(finding.dueDate), tip: "Tűzz ki a súlyossággal arányos határidőt (kritikus: napok, magas: 30 nap)." },
    { key: "javaslat", label: "Javaslat készült hozzá", done: hasRecommendation, tip: "Készíts javaslatot kézzel vagy AI-vázlatból a lenti Javaslatok blokkban." },
  ];
}

export type FindingInsights = {
  ageDays: number;
  dueInDays: number | null;
  checks: QualityCheck[];
  similar: { id: string; title: string; status: Status; severity: Severity; area?: string; words: string[]; closed: boolean }[];
  sources: { href: string; name: string; kind: string; words: string[] }[];
  laws: { id: string; name: string; cite: string; changed: boolean }[];
  /** A terület korábbi felelősei és jellemző határideje (napokban) – javaslat a kitöltéshez. */
  ownerHint?: string;
};

export async function loadFindingInsights(id: string, now: Date): Promise<FindingInsights | null> {
  const collection = await findings();
  if (!ObjectId.isValid(id)) return null;
  const finding = await collection.findOne({ _id: new ObjectId(id) });
  if (!finding) return null;
  const today = dayKey(now);

  const [others, recCount, laws] = await Promise.all([
    safe(async () => collection.find({ _id: { $ne: finding._id }, status: { $ne: "elvetett" } }, { projection: { title: 1, description: 1, area: 1, severity: 1, status: 1, owner: 1 } }).limit(2000).toArray(), []),
    safe(async () => (await recommendations()).countDocuments({ findingId: finding._id, status: { $ne: "elutasitva" } }), 0),
    safe(() => listLaws(), []),
  ]);

  const map = keywordMap(`${finding.title} ${finding.description}`);
  const mine = new Set(map.keys());
  const similar = others
    .map((other) => {
      const theirs = new Set(keywordMap(`${other.title} ${other.description}`).keys());
      const common = shared(mine, theirs);
      const score = similarity(mine, theirs) + (finding.area && other.area === finding.area ? 0.15 : 0);
      return { other, common, score };
    })
    .filter((item) => item.common.length >= 2 && item.score >= 0.34)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ other, common }) => ({
      id: String(other._id),
      title: other.title,
      status: other.status,
      severity: other.severity,
      area: other.area,
      words: common.slice(0, 4).map((word) => map.get(word) ?? word),
      closed: other.status === "lezart",
    }));

  // Kapcsolódó feltöltött iratok: a cím (ennek híján a leírás) legjellemzőbb szavai a dokumentumok szövegében.
  const titleWords = [...keywordMap(finding.title).values()];
  const words = (titleWords.length >= 2 ? titleWords : [...map.values()]).sort((a, b) => b.length - a.length).slice(0, 5);
  const sources: FindingInsights["sources"] = [];
  if (words.length) {
    const filter = { $or: words.flatMap((word) => [{ name: { $regex: looseSource(word), $options: "i" } }, { text: { $regex: looseSource(word), $options: "i" } }]) };
    const [docs, files] = await Promise.all([
      safe(async () => (await library()).find(filter, { projection: { name: 1, text: 1 } }).limit(12).toArray(), []),
      safe(async () => (await auditFiles()).find(filter, { projection: { name: 1, text: 1, auditId: 1 } }).limit(12).toArray(), []),
    ]);
    const rank = (name: string, text: string) => words.filter((word) => fold(`${name} ${text}`).includes(fold(word)));
    for (const doc of docs) sources.push({ href: `/dokumentumok/${doc._id}`, name: doc.name, kind: "Dokumentum", words: rank(doc.name, doc.text ?? "") });
    for (const file of files) {
      if (finding.fileId && String(file._id) === String(finding.fileId)) continue;
      sources.push({ href: `/ellenori-adatok/${file.auditId}/fajl/${file._id}`, name: file.name, kind: "Ellenőri fájl", words: rank(file.name, file.text ?? "") });
    }
    sources.sort((a, b) => b.words.length - a.words.length);
  }

  const haystack = fold(`${finding.title} ${finding.description} ${finding.area ?? ""}`);
  const lawIds = Object.entries(LAW_HINTS)
    .map(([lawId, hints]) => ({ lawId, hits: hints.filter((hint) => haystack.includes(hint)).length }))
    .filter((item) => item.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 2)
    .map((item) => item.lawId);
  const lawRows = lawIds.map((lawId) => {
    const base = BASE_LAWS.find((law) => law.id === lawId)!;
    return { id: lawId, name: base.name, cite: base.cite, changed: laws.find((law) => law.id === lawId)?.state === "changed" };
  });

  let ownerHint: string | undefined;
  if (!finding.owner && finding.area) {
    const counts = new Map<string, number>();
    for (const other of others) if (other.area === finding.area && other.owner) counts.set(other.owner, (counts.get(other.owner) ?? 0) + 1);
    ownerHint = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  }

  return {
    ageDays: Math.max(0, daysBetween(dayKey(finding.createdAt), today)),
    dueInDays: finding.dueDate ? daysBetween(today, finding.dueDate) : null,
    checks: qualityChecks(finding, recCount > 0),
    similar,
    sources: sources.slice(0, 5),
    laws: lawRows,
    ownerHint,
  };
}

/** A korábban használt területek és felelősök az űrlapok kiegészítő listájához. */
export async function formHints(): Promise<{ areas: string[]; owners: string[] }> {
  const [areas, owners, recOwners, auditAreas] = await Promise.all([
    safe(async () => (await findings()).distinct("area"), [] as unknown[]),
    safe(async () => (await findings()).distinct("owner"), [] as unknown[]),
    safe(async () => (await recommendations()).distinct("owner"), [] as unknown[]),
    safe(async () => (await audits()).distinct("area"), [] as unknown[]),
  ]);
  const clean = (values: unknown[]) => [...new Set(values.filter((value): value is string => typeof value === "string" && value.trim().length > 0))].sort((a, b) => a.localeCompare(b, "hu")).slice(0, 100);
  return { areas: clean([...areas, ...auditAreas]), owners: clean([...owners, ...recOwners]) };
}
