"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Check, CloudUpload, Copy, FileDown, Heading1, Heading2, Heading3, History, Italic, List,
  ListOrdered, LoaderCircle, Pilcrow, Printer, Quote, Redo2, RemoveFormatting, Strikethrough, Trash2, Underline, Undo2, type LucideIcon,
} from "lucide-react";
import { VersionHistory } from "@/components/editor/version-history";
import { Letterhead, LETTERHEAD_HTML } from "@/components/letterhead";
import { buttonClass } from "@/components/ui";
import { deleteEditorDoc, logEditorExport, saveEditorDoc } from "@/lib/actions/doc-ai";

/** Eszköztár-gomb: execCommand-parancs (a „block” a formatBlock-ot jelenti), és mikor számít aktívnak. */
type Tool = { icon: LucideIcon; label: string; command: string; value?: string; active?: string };

const BLOCKS = ["p", "h1", "h2", "h3", "blockquote"];
const GROUPS: Tool[][] = [
  [
    { icon: Undo2, label: "Visszavonás", command: "undo" },
    { icon: Redo2, label: "Újra", command: "redo" },
  ],
  [
    { icon: Pilcrow, label: "Normál szöveg", command: "formatBlock", value: "<p>", active: "p" },
    { icon: Heading1, label: "Főcím", command: "formatBlock", value: "<h1>", active: "h1" },
    { icon: Heading2, label: "Alcím", command: "formatBlock", value: "<h2>", active: "h2" },
    { icon: Heading3, label: "Kisebb cím", command: "formatBlock", value: "<h3>", active: "h3" },
    { icon: Quote, label: "Idézet", command: "formatBlock", value: "<blockquote>", active: "blockquote" },
  ],
  [
    { icon: Bold, label: "Félkövér (Ctrl+B)", command: "bold", active: "bold" },
    { icon: Italic, label: "Dőlt (Ctrl+I)", command: "italic", active: "italic" },
    { icon: Underline, label: "Aláhúzott (Ctrl+U)", command: "underline", active: "underline" },
    { icon: Strikethrough, label: "Áthúzott", command: "strikeThrough", active: "strikeThrough" },
    { icon: RemoveFormatting, label: "Formázás törlése", command: "removeFormat" },
  ],
  [
    { icon: List, label: "Felsorolás", command: "insertUnorderedList", active: "insertUnorderedList" },
    { icon: ListOrdered, label: "Számozott lista", command: "insertOrderedList", active: "insertOrderedList" },
  ],
  [
    { icon: AlignLeft, label: "Balra zárt", command: "justifyLeft" },
    { icon: AlignCenter, label: "Középre zárt", command: "justifyCenter" },
    { icon: AlignRight, label: "Jobbra zárt", command: "justifyRight" },
    { icon: AlignJustify, label: "Sorkizárt", command: "justifyFull" },
  ],
];

const exec = (command: string, value?: string) => document.execCommand(command, false, value);

/** A PannonGuard hivatalos szerkesztője: A4-es lap a cég fejlécével, formázás, automatikus mentés, nyomtatás/PDF, Word. */
export function PgEditor({ id, title: initialTitle, html, updatedAt }: { id: string; title: string; html: string; updatedAt: string }) {
  const router = useRouter();
  const bodyRef = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState(initialTitle);
  const [status, setStatus] = useState<{ state: "saved" | "dirty" | "saving" | "error"; at?: string; error?: string }>({ state: "saved", at: updatedAt });
  const [formats, setFormats] = useState<Record<string, boolean | string>>({});
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [deleting, startDelete] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const titleRef = useRef(title);
  /** A szöveg legutóbbi ismert állapota: akkor is menthető, ha a lap éppen nincs a képernyőn (a ref ilyenkor üres). */
  const latestHtml = useRef(html);
  const initialized = useRef(false);
  /** Van-e a legutóbbi mentés óta változás, illetve fut-e éppen mentés. */
  const pendingChange = useRef(false);
  const savingNow = useRef(false);

  useEffect(() => {
    // Csak az első betöltéskor: az oldalra visszatérve (a megőrzött nézet újra megjelenik) a szerkesztő maga a forrás,
    // különben a betöltéskori, régi szöveg írná felül a közben szerkesztettet.
    if (initialized.current) return;
    initialized.current = true;
    if (bodyRef.current) bodyRef.current.innerHTML = html || "<p><br></p>";
    exec("defaultParagraphSeparator", "p");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveAgain = useRef<(manual?: boolean) => Promise<void>>(async () => undefined);
  /** `manual`: a „Mentés” gomb vagy a Ctrl+S – ilyenkor az előző állapot mindig bekerül a verziótörténetbe. */
  const save = useCallback(async (manual = false) => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (savingNow.current) return;
    if (bodyRef.current) latestHtml.current = bodyRef.current.innerHTML;
    savingNow.current = true;
    pendingChange.current = false;
    setStatus({ state: "saving" });
    let result: Awaited<ReturnType<typeof saveEditorDoc>>;
    try {
      result = await saveEditorDoc(id, titleRef.current, latestHtml.current, manual);
    } catch {
      result = { error: "A mentés nem sikerült (nincs kapcsolat?). Újrapróbálom a következő módosításnál." };
    }
    savingNow.current = false;
    if (result.error) {
      pendingChange.current = true;
      setStatus({ state: "error", error: result.error });
    } else if (pendingChange.current) {
      // Mentés közben is írtak: az nem „Mentve”, hanem újabb mentés következik.
      setStatus({ state: "dirty" });
      timer.current = setTimeout(() => void saveAgain.current(), 600);
    } else {
      setStatus({ state: "saved", at: result.savedAt });
    }
  }, [id]);

  useEffect(() => {
    saveAgain.current = save;
  }, [save]);

  const changed = useCallback(() => {
    setNotice(undefined);
    if (bodyRef.current) latestHtml.current = bodyRef.current.innerHTML;
    pendingChange.current = true;
    setStatus((current) => (current.state === "saving" ? current : { state: "dirty" }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1200);
  }, [save]);

  // Az oldal elhagyásakor (másik oldalra kattintás) a függő változás azonnal mentődik, még mielőtt a lap eltűnik.
  useLayoutEffect(
    () => () => {
      if (bodyRef.current) latestHtml.current = bodyRef.current.innerHTML;
      if (pendingChange.current && !savingNow.current) {
        clearTimeout(timer.current);
        timer.current = undefined;
        pendingChange.current = false;
        void saveEditorDoc(id, titleRef.current, latestHtml.current).catch(() => undefined);
      }
    },
    [id],
  );

  // Elhagyáskor a függő mentés lefut; a mentetlen változásra a böngésző figyelmeztet.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (status.state === "dirty" || status.state === "saving") event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status.state]);

  // A nyomtatás (gombbal vagy Ctrl+P-vel) is a naplóba kerül.
  useEffect(() => {
    const logPrint = () => void logEditorExport(id, "nyomtatás/PDF");
    window.addEventListener("beforeprint", logPrint);
    return () => window.removeEventListener("beforeprint", logPrint);
  }, [id]);

  useEffect(() => {
    const update = () => {
      if (!bodyRef.current?.contains(document.getSelection()?.anchorNode ?? null)) return;
      setFormats({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        strikeThrough: document.queryCommandState("strikeThrough"),
        insertUnorderedList: document.queryCommandState("insertUnorderedList"),
        insertOrderedList: document.queryCommandState("insertOrderedList"),
        block: String(document.queryCommandValue("formatBlock")).toLowerCase(),
      });
    };
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);

  const apply = (command: string, value?: string) => {
    bodyRef.current?.focus();
    exec(command, value);
    changed();
  };
  const isActive = (tool: Tool) => (tool.active ? (BLOCKS.includes(tool.active) ? formats.block === tool.active : Boolean(formats[tool.active])) : false);
  const fileName = (title.trim() || "dokumentum").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "dokumentum";

  function downloadWord() {
    void logEditorExport(id, "Word");
    const body = bodyRef.current?.innerHTML ?? "";
    const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${title.replace(/</g, "&lt;")}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>@page{size:21cm 29.7cm;margin:2cm}body{font-family:Georgia,'Times New Roman',serif;font-size:11pt;color:#14182b;line-height:1.5}
h1{font-family:Arial,sans-serif;font-size:18pt}h2{font-family:Arial,sans-serif;font-size:14pt}h3{font-family:Arial,sans-serif;font-size:12pt}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #9aa0aa;padding:4pt 6pt;vertical-align:top}th{background:#eef0f3}blockquote{border-left:3pt solid #34d399;margin-left:0;padding-left:10pt;color:#444}</style></head>
<body>${LETTERHEAD_HTML(window.location.origin)}<h1>${title.replace(/</g, "&lt;")}</h1>${body}</body></html>`;
    const url = URL.createObjectURL(new Blob(["﻿", doc], { type: "application/msword" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${fileName}.doc`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function copyAll() {
    void logEditorExport(id, "vágólap");
    const html = `<h1>${title.replace(/</g, "&lt;")}</h1>${bodyRef.current?.innerHTML ?? ""}`;
    const text = `${title}\n\n${bodyRef.current?.innerText ?? ""}`;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
    } catch {
      await navigator.clipboard.writeText(text).catch(() => undefined);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  const statusText =
    status.state === "saving" ? "Mentés…" : status.state === "dirty" ? "Módosítva" : status.state === "error" ? status.error : status.at ? `Mentve ${new Date(status.at).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" })}` : "Mentve";

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-20 -mx-2 space-y-2 rounded-2xl border border-white/10 bg-ink-900/90 p-2 shadow-xl backdrop-blur-xl print:hidden lg:top-2">
        <div className="flex flex-wrap items-center gap-1">
          {GROUPS.map((group, index) => (
            <div key={index} className="flex items-center gap-0.5 border-r border-white/10 pr-1 last:border-0">
              {group.map((tool) => (
                <button
                  key={tool.label}
                  type="button"
                  title={tool.label}
                  aria-label={tool.label}
                  aria-pressed={tool.active ? isActive(tool) : undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => apply(tool.command, tool.value)}
                  className={`grid size-9 place-items-center rounded-lg transition ${isActive(tool) ? "bg-mint/20 text-mint" : "text-white/70 hover:bg-white/8 hover:text-white"}`}
                >
                  <tool.icon size={17} aria-hidden />
                </button>
              ))}
            </div>
          ))}
          <span className={`ml-auto flex items-center gap-1.5 px-2 text-xs ${status.state === "error" ? "text-red-300" : "text-white/50"}`} role="status">
            {status.state === "saving" ? <LoaderCircle size={13} aria-hidden className="animate-spin" /> : status.state === "saved" ? <Check size={13} aria-hidden className="text-mint" /> : null}
            {statusText}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-white/8 px-1 pt-2">
          <button type="button" onClick={() => void save(true)} title="Mentés (Ctrl+S) – az előző állapot a verziók közé kerül" className={buttonClass("secondary", "sm")}>
            <CloudUpload size={15} aria-hidden /> Mentés
          </button>
          <button
            type="button"
            title="Korábbi állapotok megtekintése és visszaállítása"
            onClick={async () => {
              // A függő változás előbb mentődik, hogy a történet a legfrissebb állapotot is tartalmazza.
              if (pendingChange.current) await save();
              setNotice(undefined);
              setHistoryOpen(true);
            }}
            className={buttonClass("secondary", "sm")}
          >
            <History size={15} aria-hidden /> Verziók
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={buttonClass("primary", "sm")}
          >
            <Printer size={15} aria-hidden /> Nyomtatás / PDF
          </button>
          <button type="button" onClick={downloadWord} className={buttonClass("secondary", "sm")}>
            <FileDown size={15} aria-hidden /> Word letöltése
          </button>
          <button type="button" onClick={copyAll} className={buttonClass("secondary", "sm")}>
            {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />} {copied ? "Másolva" : "Másolás"}
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => {
              if (!confirm("Biztosan törlöd ezt a szerkesztett dokumentumot?")) return;
              startDelete(async () => {
                await deleteEditorDoc(id);
                router.push("/szerkeszto");
              });
            }}
            className={`${buttonClass("ghost", "sm")} ml-auto text-red-200/80 hover:text-red-200`}
          >
            <Trash2 size={15} aria-hidden /> Törlés
          </button>
        </div>
      </div>

      {notice && (
        <p role="status" className="mx-auto flex w-full max-w-[52rem] items-center gap-2 rounded-xl border border-mint/25 bg-mint/8 px-4 py-2.5 text-sm text-mint-bright print:hidden">
          <Check size={15} aria-hidden className="shrink-0" /> {notice}
        </p>
      )}
      {historyOpen && (
        <VersionHistory
          docId={id}
          onClose={() => setHistoryOpen(false)}
          onRestored={({ title: restoredTitle, html: restoredHtml, savedAt }) => {
            // A szerkesztő tartalma a visszaállított verzióra cserélődik; függő mentés nincs.
            clearTimeout(timer.current);
            timer.current = undefined;
            pendingChange.current = false;
            if (bodyRef.current) bodyRef.current.innerHTML = restoredHtml || "<p><br></p>";
            latestHtml.current = restoredHtml;
            titleRef.current = restoredTitle;
            setTitle(restoredTitle);
            setStatus({ state: "saved", at: savedAt });
            setHistoryOpen(false);
            setNotice("A dokumentum visszaállt a kiválasztott verzióra. Az előző állapotot a Verziók között megtalálod.");
          }}
        />
      )}

      <article className="pg-editor-page mx-auto w-full max-w-[52rem] rounded-2xl bg-white px-8 py-10 text-[#14182b] shadow-[0_30px_80px_-30px_rgb(0_0_0/0.8)] sm:px-14 sm:py-14 print:max-w-none print:rounded-none print:p-0 print:shadow-none">
        <Letterhead />
        <textarea
          value={title}
          rows={1}
          maxLength={160}
          onChange={(event) => {
            const value = event.target.value.replace(/\n/g, " ");
            setTitle(value);
            titleRef.current = value;
            changed();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              bodyRef.current?.focus();
            }
          }}
          onBlur={() => pendingChange.current && save()}
          aria-label="Cím"
          placeholder="A dokumentum címe"
          className="mt-8 block [field-sizing:content] w-full resize-none border-0 bg-transparent p-0 font-display text-[1.7rem] leading-tight font-bold [overflow-wrap:anywhere] text-[#14182b] outline-none placeholder:text-[#14182b]/30"
        />
        <div
          ref={bodyRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="A dokumentum szövege"
          spellCheck
          lang="hu"
          onInput={changed}
          onBlur={() => pendingChange.current && save()}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
              event.preventDefault();
              void save(true);
            }
          }}
          className="pg-editor-body mt-5 min-h-[30rem] outline-none"
        />
      </article>
    </div>
  );
}
