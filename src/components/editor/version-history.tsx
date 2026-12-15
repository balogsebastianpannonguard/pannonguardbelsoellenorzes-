"use client";

import { useEffect, useState } from "react";
import { CircleAlert, History, LoaderCircle, RotateCcw, X } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { getEditorVersion, listEditorVersions, restoreEditorVersion, type VersionRow } from "@/lib/actions/doc-ai";

const REASON: Record<VersionRow["reason"], string> = {
  auto: "Automatikus mentés",
  shrink: "Nagyobb törlés előtti állapot",
  manual: "Kézi mentés előtti állapot",
  restore: "Visszaállítás előtti állapot",
};

const stamp = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const hu = new Intl.NumberFormat("hu-HU");

/** A lap stílusa az előnézet keretében (a keret szkriptet nem futtat). */
const PAGE_STYLE =
  "<style>body{font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.65;color:#14182b;margin:0;padding:26px 32px;background:#fff}h1,h2,h3,h4{font-family:Arial,sans-serif;line-height:1.25}h1{font-size:1.5rem}h2{font-size:1.2rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #c9ccd4;padding:4px 8px;vertical-align:top;text-align:left}blockquote{border-left:3px solid #34d399;margin-left:0;padding-left:1em;color:#4a5060}a{color:#0f766e}</style>";
const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Verziótörténet: a dokumentum korábbi állapotai időrendben, előnézettel. Bármelyik visszaállítható; a mostani
 * állapot ilyenkor maga is bekerül a történetbe, így a visszaállítás is visszavonható.
 */
export function VersionHistory({ docId, onClose, onRestored }: { docId: string; onClose: () => void; onRestored: (result: { title: string; html: string; savedAt?: string }) => void }) {
  const [rows, setRows] = useState<VersionRow[] | null>(null);
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [preview, setPreview] = useState<{ id: string; title: string; html: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    let alive = true;
    listEditorVersions(docId)
      .then((list) => {
        if (!alive) return;
        setRows(list);
        if (list[0]) setSelected(list[0].id);
      })
      .catch(() => alive && setError("A verziókat most nem sikerült betölteni. Próbáld újra."));
    return () => {
      alive = false;
    };
  }, [docId]);

  useEffect(() => {
    if (!selected) return;
    let alive = true;
    const timer = setTimeout(() => alive && setLoading(true), 0);
    getEditorVersion(docId, selected)
      .then((result) => {
        if (!alive) return;
        if (result.error || result.html === undefined) setError(result.error ?? "A verzió nem tölthető be.");
        else {
          setError(undefined);
          setPreview({ id: selected, title: result.title ?? "", html: result.html });
        }
      })
      .catch(() => alive && setError("A verzió nem tölthető be."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [docId, selected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !restoring && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, restoring]);

  async function restore() {
    if (!selected || restoring) return;
    const row = rows?.find((item) => item.id === selected);
    if (!window.confirm(`Visszaállítod a dokumentumot erre a verzióra?\n\n${row ? stamp.format(new Date(row.savedAt)) : ""}\n\nA mostani állapot nem vész el: bekerül a verziók közé, onnan bármikor visszahozható.`)) return;
    setRestoring(true);
    try {
      const result = await restoreEditorVersion(docId, selected);
      if (result.error || result.html === undefined) setError(result.error ?? "A visszaállítás nem sikerült.");
      else onRestored({ title: result.title ?? "", html: result.html, savedAt: result.savedAt });
    } catch {
      setError("A visszaállítás nem sikerült. Próbáld újra.");
    } finally {
      setRestoring(false);
    }
  }

  const current = rows?.find((item) => item.id === selected);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink-950/75 backdrop-blur-sm print:hidden" role="dialog" aria-modal="true" aria-label="Verziótörténet" onClick={(event) => event.target === event.currentTarget && !restoring && onClose()}>
      <div className="pg-wn-fade flex h-full w-full max-w-5xl flex-col border-l border-white/10 bg-ink-900 shadow-2xl">
        <header className="flex items-center gap-3 border-b border-white/8 px-5 py-4">
          <span className="grid size-10 place-items-center rounded-xl bg-mint/15 text-mint">
            <History size={19} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-semibold">Verziótörténet</h2>
            <p className="truncate text-xs text-white/50">A dokumentum korábbi állapotai. Válassz egyet a megtekintéshez, és ha kell, állítsd vissza.</p>
          </div>
          <button type="button" onClick={onClose} disabled={restoring} aria-label="Bezárás" className="grid size-9 place-items-center rounded-lg text-white/55 transition hover:bg-white/8 hover:text-white">
            <X size={18} aria-hidden />
          </button>
        </header>

        {error && (
          <p role="alert" className="flex items-center gap-2 border-b border-red-400/20 bg-red-500/10 px-5 py-2.5 text-sm text-red-100">
            <CircleAlert size={15} aria-hidden className="shrink-0" /> {error}
          </p>
        )}

        {rows === null && !error ? (
          <div className="grid flex-1 place-items-center text-white/50">
            <LoaderCircle size={26} aria-hidden className="animate-spin text-mint" />
          </div>
        ) : rows && rows.length === 0 ? (
          <div className="grid flex-1 place-items-center px-8 text-center">
            <div>
              <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white/6 text-white/60">
                <History size={26} aria-hidden />
              </span>
              <p className="mt-4 font-display text-lg font-semibold">Még nincs korábbi verzió</p>
              <p className="mt-1 max-w-md text-sm leading-relaxed text-white/55">
                Szerkesztés közben a rendszer néhány percenként, nagyobb törlés előtt pedig mindig eltárolja a dokumentum előző állapotát. A „Mentés” gomb is új verziót rögzít.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,14rem)_minmax(0,1fr)] md:grid-cols-[19rem_minmax(0,1fr)] md:grid-rows-1">
            <ol className="overflow-y-auto border-b border-white/8 p-2 [scrollbar-width:thin] md:border-r md:border-b-0" aria-label="Verziók">
              {rows?.map((row, index) => (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(row.id)}
                    aria-current={selected === row.id ? "true" : undefined}
                    className={`w-full rounded-xl px-3 py-2.5 text-left transition ${selected === row.id ? "bg-mint/12 ring-1 ring-mint/35 ring-inset" : "hover:bg-white/5"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold tabular-nums">{stamp.format(new Date(row.savedAt))}</span>
                      {index === 0 && <span className="rounded-full bg-white/8 px-2 py-0.5 text-[0.62rem] font-semibold text-white/60">legutóbbi</span>}
                    </span>
                    <span className={`mt-0.5 block text-[0.68rem] font-semibold ${row.reason === "shrink" ? "text-amber-200" : "text-mint/80"}`}>{REASON[row.reason]}</span>
                    <span className="mt-1 line-clamp-2 block text-xs text-white/50">{row.snippet || "(üres dokumentum)"}</span>
                    <span className="mt-1 block text-[0.65rem] text-white/35">{hu.format(row.chars)} karakter</span>
                  </button>
                </li>
              ))}
            </ol>

            <div className="flex min-h-0 flex-col">
              <div className="flex flex-wrap items-center gap-3 border-b border-white/8 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{preview?.title || current?.title || "Névtelen dokumentum"}</p>
                  <p className="text-xs text-white/45">{current ? `${stamp.format(new Date(current.savedAt))} · ${hu.format(current.chars)} karakter` : ""}</p>
                </div>
                <button type="button" onClick={restore} disabled={!preview || loading || restoring} className={buttonClass("primary", "sm")}>
                  {restoring ? <LoaderCircle size={15} aria-hidden className="animate-spin" /> : <RotateCcw size={15} aria-hidden />} Visszaállítás erre a verzióra
                </button>
              </div>
              <div className="relative min-h-0 flex-1 bg-white">
                {preview && (
                  <iframe
                    sandbox=""
                    title="A kiválasztott verzió előnézete"
                    srcDoc={`<!doctype html><html lang="hu"><head><meta charset="utf-8">${PAGE_STYLE}</head><body><h1>${escape(preview.title)}</h1>${preview.html}</body></html>`}
                    className="h-full w-full"
                  />
                )}
                {loading && (
                  <div className="absolute inset-0 grid place-items-center bg-white/70">
                    <LoaderCircle size={26} aria-hidden className="animate-spin text-emerald-600" />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
