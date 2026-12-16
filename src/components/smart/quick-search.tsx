"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  CornerDownLeft,
  FilePenLine,
  FileText,
  Files,
  FileScan,
  Flame,
  FolderKanban,
  History,
  Languages,
  LayoutDashboard,
  Lightbulb,
  LoaderCircle,
  Plus,
  Scale,
  Search,
  SearchX,
  ShieldCheck,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { quickSearch } from "@/lib/actions/search";
import type { SearchHit, SearchKind } from "@/lib/search";
import { fold, highlightParts } from "@/lib/smart-text";

/** Bármelyik gomb megnyithatja vele a keresőt: `window.dispatchEvent(new Event(SEARCH_EVENT))`. */
export const SEARCH_EVENT = "pg:search";
/** Pajzs megnyitása egy adott fülön (pl. a digitalizált iratok találatából). */
export const PAJZS_OPEN_EVENT = "pajzs:open";

const RECENT_KEY = "pg-belso-kereses-v1";

export const KIND_ICON: Record<SearchKind, LucideIcon> = {
  finding: SearchX,
  recommendation: Lightbulb,
  tender: FolderKanban,
  audit: ClipboardList,
  auditFile: FileText,
  library: Files,
  digitized: FileScan,
  dataset: Table2,
  translation: Languages,
  editor: FilePenLine,
  law: Scale,
};

export const KIND_LABEL: Record<SearchKind, string> = {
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
};

type Command = { label: string; hint: string; href: string; icon: LucideIcon; words: string };

const COMMANDS: Command[] = [
  { label: "Áttekintés", hint: "Ugrás", href: "/", icon: LayoutDashboard, words: "fooldal kezdolap attekintes dashboard" },
  { label: "Kockázati térkép", hint: "Ugrás", href: "/elemzes", icon: Flame, words: "kockazat terkep elemzes trend visszatero hotertkep oregedes felelos terheles" },
  { label: "Határidőnaptár", hint: "Ugrás", href: "/naptar", icon: CalendarDays, words: "naptar hatarido datum esemeny ics" },
  { label: "Új megállapítás rögzítése", hint: "Művelet", href: "/hianyossagok#uj-megallapitas", icon: Plus, words: "uj megallapitas hianyossag felvetel rogzites" },
  { label: "Hiányosságok", hint: "Ugrás", href: "/hianyossagok", icon: SearchX, words: "hianyossagok megallapitasok" },
  { label: "Javaslattétel", hint: "Ugrás", href: "/javaslatok", icon: Lightbulb, words: "javaslatok javaslattetel intezkedes" },
  { label: "Vezetői összefoglaló", hint: "Ugrás", href: "/javaslatok/osszefoglalo", icon: FileText, words: "vezetoi osszefoglalo nyomtatas riport" },
  { label: "Pályázati anyagok", hint: "Ugrás", href: "/palyazatok", icon: FolderKanban, words: "palyazatok tender melleklet kozbeszerzes" },
  { label: "Adatok és ábrák · ellenőri próbák", hint: "Ugrás", href: "/adatfeldolgozas", icon: ChartColumn, words: "adatok abrak diagram excel csv benford mintavetel duplikatum proba adatfeldolgozas" },
  { label: "Fordítás", hint: "Ugrás", href: "/forditas", icon: Languages, words: "forditas nyelv deepl szotar" },
  { label: "Ellenőri adatok · jelentéskészítés", hint: "Ugrás", href: "/ellenori-adatok", icon: ClipboardList, words: "ellenori adatok ellenorzes fajl feltoltes jelentes" },
  { label: "Jogszabályok", hint: "Ugrás", href: "/jogszabalyok", icon: Scale, words: "jogszabalyok torveny valtozas njt" },
  { label: "Dokumentumok", hint: "Ugrás", href: "/dokumentumok", icon: Files, words: "dokumentumok iratok feltoltes pdf word ocr" },
  { label: "PannonGuard szerkesztő", hint: "Ugrás", href: "/szerkeszto", icon: FilePenLine, words: "szerkeszto dokumentum fejleces word pdf" },
  { label: "Biztonság és tevékenységnapló", hint: "Ugrás", href: "/biztonsag", icon: ShieldCheck, words: "biztonsag naplo jelszo ketlepcsos munkamenet" },
];

type Row = { key: string; title: string; snippet?: string; meta?: string; badge: string; icon: LucideIcon; href: string };

export function Marked({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlightParts(text, terms).map((part, index) =>
        part.hit ? (
          <mark key={index} className="rounded-sm bg-mint/25 px-0.5 text-mint-bright">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** A találatra kattintás: belső oldalra navigál, vagy megnyitja Pajzs megfelelő fülét. */
export function followHit(href: string, push: (href: string) => void) {
  if (href.startsWith("pajzs:")) window.dispatchEvent(new CustomEvent(PAJZS_OPEN_EVENT, { detail: { tab: href.slice(6) } }));
  else push(href);
}

/**
 * Gyorskereső és parancspaletta: a „/” billentyűvel (vagy a menü keresőmezőjével) nyílik, egyszerre keres az oldalak,
 * a műveletek és a felhasználó minden adata között. Nyilakkal és Enterrel egér nélkül is használható.
 */
export function QuickSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const request = useRef(0);

  useEffect(() => {
    const show = () => setOpen(true);
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener(SEARCH_EVENT, show);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(SEARCH_EVENT, show);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const focus = setTimeout(() => {
      try {
        setRecent((JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as string[]).filter((item) => typeof item === "string").slice(0, 5));
      } catch {}
      inputRef.current?.select();
    }, 20);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(focus);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  // Gépelés közbeni keresés rövid késleltetéssel; a lekésett válasz nem írja felül a frissebbet.
  useEffect(() => {
    const text = query.trim();
    const mine = ++request.current;
    const short = !open || text.length < 2;
    const timer = setTimeout(() => {
      setActive(0);
      if (short) {
        setHits([]);
        setTerms([]);
        setBusy(false);
        setFailed(false);
        return;
      }
      setBusy(true);
      quickSearch(text)
        .then((result) => {
          if (request.current !== mine) return;
          setActive(0);
          setHits(result.hits);
          setTerms(result.terms);
          setFailed(false);
        })
        .catch(() => {
          if (request.current === mine) setFailed(true);
        })
        .finally(() => {
          if (request.current === mine) setBusy(false);
        });
    }, short ? 0 : 220);
    return () => clearTimeout(timer);
  }, [query, open]);

  const commands = useMemo(() => {
    const needle = fold(query.trim());
    if (!needle) return COMMANDS.slice(0, 4);
    const words = needle.split(/\s+/);
    return COMMANDS.filter((command) => words.every((word) => fold(command.label).includes(word) || command.words.includes(word))).slice(0, 4);
  }, [query]);

  const rows: Row[] = useMemo(
    () => [
      ...commands.map((command) => ({ key: `c:${command.href}`, title: command.label, badge: command.hint, icon: command.icon, href: command.href })),
      ...hits.map((hit) => ({ key: `${hit.kind}:${hit.id}`, title: hit.title, snippet: hit.snippet, meta: hit.meta, badge: KIND_LABEL[hit.kind], icon: KIND_ICON[hit.kind], href: hit.href })),
    ],
    [commands, hits],
  );

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function remember(text: string) {
    const clean = text.trim();
    if (clean.length < 2) return;
    try {
      const next = [clean, ...recent.filter((item) => item !== clean)].slice(0, 5);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
  }

  function close() {
    setOpen(false);
  }

  function go(href: string) {
    remember(query);
    close();
    followHit(href, (target) => router.push(target));
  }

  const allHref = `/kereses?q=${encodeURIComponent(query.trim())}`;

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((value) => Math.min(rows.length - 1, value + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((value) => Math.max(0, value - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey || !rows[active]) {
        if (query.trim().length >= 2) go(allHref);
      } else go(rows[active].href);
    }
  }

  if (!open) return null;
  const searched = query.trim().length >= 2;

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center p-3 pt-[9vh] print:hidden sm:p-6 sm:pt-[12vh]" role="dialog" aria-modal="true" aria-label="Keresés mindenben" onKeyDown={onKeyDown}>
      <button type="button" aria-label="Bezárás" onClick={close} className="pg-wn-fade absolute inset-0 cursor-default bg-ink-950/75 backdrop-blur-md" />
      <div className="pg-panel pg-pop relative flex max-h-[min(40rem,78vh)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9),0_0_0_1px_rgba(52,211,153,0.14)]">
        <div className="flex items-center gap-3 border-b border-white/8 px-5 py-4">
          {busy ? <LoaderCircle size={20} aria-hidden className="shrink-0 animate-spin text-mint" /> : <Search size={20} aria-hidden className="shrink-0 text-mint" />}
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={120}
            placeholder="Keress megállapítást, iratot, pályázatot, jogszabályt… vagy írd be, hova mennél"
            aria-label="Keresés mindenben"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-white/35"
          />
          <kbd className="hidden shrink-0 rounded-md border border-white/12 bg-white/5 px-1.5 py-0.5 text-[0.65rem] font-semibold text-white/45 sm:block">Esc</kbd>
        </div>

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]">
          {!searched && recent.length > 0 && (
            <div className="px-2 pt-1 pb-2">
              <p className="mb-1.5 flex items-center gap-1.5 text-[0.65rem] font-bold tracking-[0.16em] text-white/35 uppercase">
                <History size={11} aria-hidden /> Legutóbbi keresések
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recent.map((item) => (
                  <button key={item} type="button" onClick={() => setQuery(item)} className="rounded-full border border-white/10 bg-white/4 px-3 py-1 text-xs text-white/70 transition hover:border-mint/40 hover:text-white">
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}

          {rows.map((row, index) => {
            const Icon = row.icon;
            const selected = index === active;
            return (
              <button
                key={row.key}
                type="button"
                data-row={index}
                onMouseMove={() => setActive(index)}
                onClick={() => go(row.href)}
                className={`flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left transition ${selected ? "bg-mint/10 ring-1 ring-mint/25 ring-inset" : "hover:bg-white/4"}`}
              >
                <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl ${selected ? "bg-mint/20 text-mint" : "bg-white/5 text-white/55"}`}>
                  <Icon size={17} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium text-white/90">
                      <Marked text={row.title} terms={terms} />
                    </span>
                    <span className="shrink-0 rounded-full bg-white/6 px-2 py-0.5 text-[0.62rem] font-semibold tracking-wide text-white/50 uppercase">{row.badge}</span>
                  </span>
                  {row.snippet && (
                    <span className="mt-0.5 line-clamp-2 block text-[0.8rem] leading-snug text-white/50">
                      <Marked text={row.snippet} terms={terms} />
                    </span>
                  )}
                  {row.meta && <span className="mt-0.5 block truncate text-[0.7rem] text-white/35">{row.meta}</span>}
                </span>
                {selected && <CornerDownLeft size={15} aria-hidden className="mt-2.5 shrink-0 text-mint" />}
              </button>
            );
          })}

          {searched && !busy && !failed && hits.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-white/50">
              Nincs találat erre: „{query.trim()}”. Próbáld rövidebb szóval – az ékezet és a kis/nagybetű nem számít.
            </p>
          )}
          {failed && <p className="px-4 py-6 text-center text-sm text-amber-200">A keresés most nem sikerült, próbáld újra.</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/8 bg-ink-950/40 px-5 py-2.5 text-[0.7rem] text-white/40">
          <span>↑↓ lépkedés · Enter megnyitás · a feltöltött iratok teljes szövegében is keres</span>
          {searched && (
            <button type="button" onClick={() => go(allHref)} className="inline-flex items-center gap-1 font-semibold text-mint hover:text-mint-bright">
              Összes találat <ArrowRight size={12} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** A menü keresőmezője: kattintásra (vagy a „/” billentyűre) a gyorskereső nyílik meg. */
export function SearchLauncher({ compact = false }: { compact?: boolean }) {
  const open = () => window.dispatchEvent(new Event(SEARCH_EVENT));
  if (compact) {
    return (
      <button type="button" onClick={open} aria-label="Keresés mindenben" title="Keresés mindenben ( / )" className="grid size-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/5 text-white/70 transition hover:border-mint/40 hover:text-mint">
        <Search size={17} aria-hidden />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={open}
      title="Keresés mindenben ( / )"
      className="group flex h-10 w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/4 px-3 text-sm text-white/45 transition hover:border-mint/40 hover:bg-white/6 hover:text-white/80"
    >
      <Search size={16} aria-hidden className="shrink-0 text-mint/80" />
      <span className="flex-1 text-left">Keresés mindenben…</span>
      <kbd className="rounded-md border border-white/12 bg-white/5 px-1.5 py-0.5 text-[0.65rem] font-semibold text-white/45 group-hover:text-white/70">/</kbd>
    </button>
  );
}
