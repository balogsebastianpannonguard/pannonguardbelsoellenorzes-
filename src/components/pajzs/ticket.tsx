"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Bug, ChevronDown, CircleCheck, Lightbulb, LoaderCircle, MailWarning, Send } from "lucide-react";
import type { PajzsApi, TicketResult } from "@/components/pajzs/api";
import { Confetti } from "@/components/pajzs/charts";

const KINDS = [
  { key: "hiba", label: "Hiba", hint: "Valami nem működik", icon: Bug },
  { key: "keres", label: "Kérés", hint: "Új funkció, módosítás", icon: Lightbulb },
] as const;
const PRIORITIES = [
  { key: "alacsony", label: "Alacsony", tone: "border-emerald-400/50 bg-emerald-400/10 text-emerald-100" },
  { key: "normal", label: "Normál", tone: "border-violet-bright/60 bg-violet/25 text-white" },
  { key: "surgos", label: "Sürgős", tone: "border-red-400/60 bg-red-500/15 text-red-100" },
] as const;

export function TicketForm({
  api,
  page,
  initialText,
  diagnostics = [],
  onBack,
  onDone,
  onHappy,
}: {
  api: PajzsApi;
  page: string;
  initialText: string;
  diagnostics?: string[];
  onBack: () => void;
  onDone: () => void;
  onHappy: () => void;
}) {
  const [kind, setKind] = useState<string>("hiba");
  const [priority, setPriority] = useState<string>("normal");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState(initialText);
  const [result, setResult] = useState<TicketResult | null>(null);
  const [attachLog, setAttachLog] = useState(true);
  const [showLog, setShowLog] = useState(false);
  const [pending, setPending] = useState(false);
  const [mine, setMine] = useState<Awaited<ReturnType<NonNullable<PajzsApi["tickets"]>>>>([]);
  const [showMine, setShowMine] = useState(false);

  // Korábbi bejelentések (jegyszám visszakereséséhez); hiba esetén a lista egyszerűen nem jelenik meg.
  useEffect(() => {
    let alive = true;
    api
      .tickets?.()
      .then((rows) => alive && setMine(rows))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [api, result?.ok]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setResult(null);
    setPending(true);
    try {
      const response = await api.ticket({ kind, priority, title, description, page, diagnostics: attachLog ? diagnostics : [] });
      setResult(response);
      if (response.ok) onHappy();
    } catch {
      setResult({ error: "Nem sikerült elérni a szervert. Mielőtt újraküldöd, nézd meg lent a korábbi bejelentéseid között, nem jött-e mégis létre." });
    } finally {
      setPending(false);
    }
  }

  if (result?.ok) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <Confetti />
        <span className="pg-pop grid size-16 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
          <CircleCheck size={34} aria-hidden />
        </span>
        <div className="pg-pop">
          <p className="font-display text-lg font-semibold">Köszönöm, felvettem!</p>
          <p className="mt-1 text-sm text-white/60">
            A jegy azonosítója <span className="rounded-md border border-mint/50 bg-ink-950 px-2 py-0.5 font-mono text-mint">{result.number}</span>
          </p>
        </div>
        <p className="text-xs leading-relaxed text-white/50">
          {result.emailed ? "Értesítő levél ment a fejlesztőnek, és a válasz a belépési e-mail-címedre érkezik." : "A jegy el van mentve, de az értesítő levelet most nem sikerült elküldeni. Szólj egy kollégának."}
        </p>
        <button type="button" onClick={onDone} className="pg-button h-11 rounded-xl px-6 text-sm font-semibold">
          Rendben
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 text-sm [scrollbar-width:thin]">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Típus">
          {KINDS.map(({ key, label, hint, icon: Icon }) => (
            <button key={key} type="button" role="radio" aria-checked={kind === key} onClick={() => setKind(key)} className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${kind === key ? "border-mint/70 bg-mint/10" : "border-white/10 bg-white/4 hover:border-white/25"}`}>
              <Icon size={18} aria-hidden className={kind === key ? "text-mint" : "text-white/50"} />
              <span>
                <span className="block font-semibold">{label}</span>
                <span className="block text-[0.7rem] text-white/45">{hint}</span>
              </span>
            </button>
          ))}
        </div>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold tracking-wide text-white/60">Rövid cím</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required placeholder={kind === "hiba" ? "pl. A fájl feltöltése az ellenőri adatoknál nem megy" : "pl. Megállapítások exportja Excelbe"} className="pg-field h-11 w-full rounded-xl bg-transparent px-3.5 text-sm text-white outline-none placeholder:text-white/30" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold tracking-wide text-white/60">{kind === "hiba" ? "Mit tapasztalsz? Mit vártál helyette?" : "Mit szeretnél, és mire jó?"}</span>
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={4000} required rows={5} className="pg-field w-full resize-none rounded-xl bg-transparent px-3.5 py-2.5 text-sm leading-relaxed text-white outline-none placeholder:text-white/30" placeholder="Írd le lépésről lépésre. Személyes adatot (jelszó, lakcím, azonosító) ne írj be." />
        </label>
        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold tracking-wide text-white/60">Mennyire sürgős?</legend>
          <div className="grid grid-cols-3 gap-2">
            {PRIORITIES.map(({ key, label, tone }) => (
              <button key={key} type="button" aria-pressed={priority === key} onClick={() => setPriority(key)} className={`h-10 rounded-xl border text-xs font-semibold transition ${priority === key ? tone : "border-white/10 bg-white/4 text-white/55 hover:border-white/25"}`}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="space-y-2 rounded-lg bg-white/4 px-3 py-2 text-[0.7rem] text-white/45">
          <p>
            Automatikusan mellékelem: a jelenlegi oldalt (<span className="font-mono text-white/70">{page}</span>), az eszközöd típusát és a neved.
          </p>
          {diagnostics.length > 0 && (
            <div className="border-t border-white/8 pt-2">
              <div className="flex items-center gap-2">
                <label className="flex flex-1 cursor-pointer items-center gap-2 text-white/70">
                  <input type="checkbox" checked={attachLog} onChange={(event) => setAttachLog(event.target.checked)} className="size-3.5 accent-mint" />
                  Technikai napló ({diagnostics.length} bejegyzés) mellékelése
                </label>
                <button type="button" onClick={() => setShowLog(!showLog)} className="text-mint hover:underline">
                  {showLog ? "Elrejt" : "Megnéz"}
                </button>
              </div>
              {showLog && (
                <ul className="mt-2 max-h-28 space-y-1 overflow-y-auto rounded-md bg-ink-950/70 p-2 font-mono text-[0.62rem] leading-snug text-white/65 [scrollbar-width:thin]">
                  {diagnostics.map((line, index) => (
                    <li key={index} className="break-words">
                      {line}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        {result?.error && (
          <p role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-100">
            {result.error}
          </p>
        )}
        {mine.length > 0 && (
          <div className="rounded-xl border border-white/8 bg-white/3">
            <button type="button" onClick={() => setShowMine(!showMine)} aria-expanded={showMine} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold text-white/70 transition hover:text-white">
              Korábbi bejelentéseim ({mine.length})
              <ChevronDown size={15} aria-hidden className={`transition ${showMine ? "rotate-180" : ""}`} />
            </button>
            {showMine && (
              <ul className="max-h-44 divide-y divide-white/6 overflow-y-auto border-t border-white/8 [scrollbar-width:thin]">
                {mine.map((ticket) => (
                  <li key={ticket.number} className="px-3 py-2 text-xs">
                    <p className="flex items-center gap-2">
                      <span className="rounded-md border border-mint/40 bg-ink-950 px-1.5 py-0.5 font-mono text-[0.68rem] text-mint">{ticket.number}</span>
                      <span className="text-white/40">{new Date(ticket.createdAt).toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "short", day: "numeric" })}</span>
                      {!ticket.emailed && (
                        <span className="ml-auto flex items-center gap-1 text-amber-300" title="Az értesítő levél nem ment el; a jegy ettől még el van mentve.">
                          <MailWarning size={12} aria-hidden /> levél nem ment el
                        </span>
                      )}
                    </p>
                    <p className="mt-1 truncate text-white/80">{ticket.title}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-white/8 p-3">
        <button type="button" onClick={onBack} className="flex h-11 items-center gap-1.5 rounded-xl border border-white/12 px-4 text-sm text-white/70 transition hover:border-white/30 hover:text-white">
          <ArrowLeft size={16} aria-hidden /> Vissza
        </button>
        <button type="submit" disabled={pending} className="pg-button flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-sm font-semibold disabled:opacity-60">
          {pending ? <LoaderCircle size={18} aria-hidden className="animate-spin" /> : <Send size={16} aria-hidden />}
          Bejelentés elküldése
        </button>
      </div>
    </form>
  );
}
