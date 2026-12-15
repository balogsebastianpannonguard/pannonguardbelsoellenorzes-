"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CircleAlert, CircleCheck, FileText, FileUp, Image as ImageIcon, LoaderCircle, RotateCcw, Sheet, UploadCloud, X } from "lucide-react";
import { buttonClass } from "@/components/ui";
import type { FormState } from "@/lib/form";

/** A szerverműveletek kéréskorlátja 4,5 MB; egy fájlra 4 MB jut. */
const MAX_BYTES = 4 * 1024 * 1024;

type Status = "waiting" | "uploading" | "done" | "error";
type Item = { key: string; file: File; status: Status; note?: string; id?: string };

const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function FileIcon({ name }: { name: string }) {
  const Icon = /\.(png|jpe?g|webp)$/i.test(name) ? ImageIcon : /\.(xlsx|csv)$/i.test(name) ? Sheet : FileText;
  return <Icon size={17} aria-hidden />;
}

/**
 * Feltöltési sor: a fájlok egyenként mennek a szerverre, így mindegyik saját 4 MB-os keretet és saját feldolgozási
 * időt kap (szkennelt iratnál a szövegfelismerés lassú), a hibás fájl pedig nem állítja meg a többit. Minden fájl
 * állapota külön látszik, a sikertelen újrapróbálható.
 */
export function UploadQueue({
  action,
  accept,
  title,
  hint,
  submitLabel = "Feltöltés",
  busyLabel = "Feltöltés és olvasás…",
  maxFiles = 20,
  fields,
  linkBase,
  compact = false,
}: {
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
  /** Elfogadott kiterjesztések, pl. „.pdf,.docx”. */
  accept: string;
  title: string;
  hint: string;
  submitLabel?: string;
  busyLabel?: string;
  maxFiles?: number;
  /** További űrlapmezők minden kéréshez (pl. az ellenőrzés azonosítója). */
  fields?: Record<string, string>;
  /** Ha a szerver azonosítót ad vissza, ide mutat a „Megnyitás” link (pl. „/dokumentumok”). */
  linkBase?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);
  const mounted = useRef(true);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    // Az effekt újrafutáskor (megőrzött nézet újbóli megjelenése) vissza is állítja a jelzőt.
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const extensions = accept.split(",").map((part) => part.trim().toLowerCase());

  const add = useCallback(
    (list: FileList | File[] | null) => {
      const incoming = [...(list ?? [])];
      if (!incoming.length) return;
      setNotice(undefined);
      setItems((current) => {
        const next = [...current];
        let skipped = 0;
        for (const file of incoming) {
          const key = `${file.name}|${file.size}|${file.lastModified}`;
          if (next.some((item) => item.key === key)) continue;
          if (next.filter((item) => item.status !== "done").length >= maxFiles) {
            skipped += 1;
            continue;
          }
          const extension = `.${file.name.split(".").pop()?.toLowerCase() ?? ""}`;
          const problem = !extensions.includes(extension)
            ? "nem támogatott fájltípus"
            : file.size === 0
              ? "üres fájl (0 bájt)"
              : file.size > MAX_BYTES
                ? `túl nagy (${sizeLabel(file.size)}); egy fájl legfeljebb 4 MB lehet`
                : undefined;
          next.push({ key, file, status: problem ? "error" : "waiting", note: problem });
        }
        if (skipped) setNotice(`Egyszerre legfeljebb ${maxFiles} fájl állhat sorban; ${skipped} kimaradt.`);
        return next;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accept, maxFiles],
  );

  // Ha a fájl a mezőn kívülre esik, a böngésző megnyitná (és elnavigálna az oldalról): ezt megakadályozzuk.
  useEffect(() => {
    const stop = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  const patch = (key: string, change: Partial<Item>) => setItems((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)));

  async function run() {
    if (running) return;
    setRunning(true);
    setNotice(undefined);
    let sent = 0;
    try {
      for (;;) {
        const next = itemsRef.current.find((item) => item.status === "waiting");
        if (!next || !mounted.current) break;
        patch(next.key, { status: "uploading", note: undefined });
        // A ref a következő kör előtt frissüljön.
        itemsRef.current = itemsRef.current.map((item) => (item.key === next.key ? { ...item, status: "uploading" } : item));
        const formData = new FormData();
        for (const [name, value] of Object.entries(fields ?? {})) formData.set(name, value);
        formData.append("files", next.file);
        try {
          const result = await action({}, formData);
          sent += 1;
          // Az üzenet elejéről lemarad a fájlnév: a sorban már ott van.
          const clean = (text?: string) => (text?.startsWith(`${next.file.name.slice(0, 160)}: `) ? text.slice(next.file.name.slice(0, 160).length + 2) : text);
          const change: Partial<Item> = result.ok ? { status: "done", id: result.id, note: clean(result.message) } : { status: "error", note: clean(result.error) ?? "A feltöltés nem sikerült." };
          itemsRef.current = itemsRef.current.map((item) => (item.key === next.key ? { ...item, ...change } : item));
          if (mounted.current) patch(next.key, change);
        } catch {
          const change: Partial<Item> = { status: "error", note: "A szerver nem válaszolt időben (nagy vagy nehezen olvasható fájl). Próbáld újra." };
          itemsRef.current = itemsRef.current.map((item) => (item.key === next.key ? { ...item, ...change } : item));
          if (mounted.current) patch(next.key, change);
        }
      }
    } finally {
      if (mounted.current) {
        setRunning(false);
        if (sent) router.refresh();
      }
    }
  }

  const waiting = items.filter((item) => item.status === "waiting").length;
  const done = items.filter((item) => item.status === "done").length;
  const failed = items.filter((item) => item.status === "error").length;
  const finished = items.length > 0 && !running && waiting === 0;

  return (
    <div className="space-y-4">
      <label
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          add(event.dataTransfer.files);
        }}
        onPaste={(event) => add(event.clipboardData.files)}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 text-center transition ${compact ? "py-7" : "py-10"} ${
          dragging ? "scale-[1.01] border-mint bg-mint/10" : "border-white/15 hover:border-mint/40 hover:bg-white/3"
        }`}
      >
        <span className={`grid place-items-center rounded-2xl bg-mint/12 text-mint ring-1 ring-mint/20 transition ${compact ? "size-11" : "size-14"} ${dragging ? "scale-110" : ""}`}>
          <UploadCloud size={compact ? 22 : 28} aria-hidden />
        </span>
        <span className="mt-1 font-medium">{dragging ? "Engedd el a fájlokat" : title}</span>
        <span className="max-w-xl text-xs leading-relaxed text-white/45">{hint}</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          className="sr-only"
          onChange={(event) => {
            add(event.target.files);
            // Ugyanaz a fájl újra kiválasztható legyen (pl. törlés után).
            event.target.value = "";
          }}
        />
      </label>

      {items.length > 0 && (
        <ul className="divide-y divide-white/6 overflow-hidden rounded-2xl border border-white/8 bg-white/2">
          {items.map((item) => (
            <li key={item.key} className="flex items-center gap-3 px-3.5 py-2.5">
              <span
                className={`grid size-9 shrink-0 place-items-center rounded-lg ${
                  item.status === "done" ? "bg-mint/15 text-mint" : item.status === "error" ? "bg-red-500/12 text-red-300" : "bg-white/6 text-white/60"
                }`}
              >
                {item.status === "uploading" ? (
                  <LoaderCircle size={17} aria-hidden className="animate-spin text-mint" />
                ) : item.status === "done" ? (
                  <CircleCheck size={17} aria-hidden />
                ) : item.status === "error" ? (
                  <CircleAlert size={17} aria-hidden />
                ) : (
                  <FileIcon name={item.file.name} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={item.file.name}>
                  {item.file.name}
                </p>
                <p className={`text-xs [overflow-wrap:anywhere] ${item.status === "error" ? "text-red-300" : item.status === "done" ? "text-mint-bright/80" : "text-white/45"}`}>
                  {sizeLabel(item.file.size)}
                  {" · "}
                  {item.status === "waiting" ? "feltöltésre vár" : item.status === "uploading" ? busyLabel : item.status === "done" ? (item.note ?? "feltöltve") : (item.note ?? "hiba")}
                </p>
              </div>
              {item.status === "done" && item.id && linkBase && (
                <Link href={`${linkBase}/${item.id}`} className={buttonClass("secondary", "sm")}>
                  Megnyitás <ArrowRight size={14} aria-hidden />
                </Link>
              )}
              {item.status === "error" && item.file.size > 0 && item.file.size <= MAX_BYTES && !item.note?.startsWith("nem támogatott") && (
                <button type="button" onClick={() => patch(item.key, { status: "waiting", note: undefined })} disabled={running} className={buttonClass("secondary", "sm")}>
                  <RotateCcw size={14} aria-hidden /> Újra
                </button>
              )}
              {item.status !== "uploading" && (
                <button
                  type="button"
                  aria-label={`${item.file.name} eltávolítása a listáról`}
                  onClick={() => setItems((current) => current.filter((other) => other.key !== item.key))}
                  className="grid size-8 shrink-0 place-items-center rounded-lg text-white/40 transition hover:bg-white/8 hover:text-white"
                >
                  <X size={15} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className={`min-h-5 text-sm ${failed && finished ? "text-amber-200" : "text-white/55"}`}>
          {notice ??
            (running
              ? `Feltöltés folyamatban: ${done + failed + 1} / ${items.length}. Ne zárd be az oldalt.`
              : finished
                ? `${done} fájl feltöltve${failed ? `, ${failed} nem sikerült – a hibát a fájl sorában látod.` : "."}`
                : waiting
                  ? `${waiting} fájl vár feltöltésre.`
                  : "")}
        </p>
        <div className="flex flex-wrap gap-2">
          {finished && done > 0 && (
            <button type="button" className={buttonClass("ghost")} onClick={() => setItems((current) => current.filter((item) => item.status !== "done"))}>
              Kész tételek elrejtése
            </button>
          )}
          <button type="button" onClick={waiting ? run : () => inputRef.current?.click()} disabled={running} className={buttonClass("primary")}>
            {running ? <LoaderCircle size={17} aria-hidden className="animate-spin" /> : <FileUp size={17} aria-hidden />}
            {running ? "Feltöltés…" : waiting ? `${submitLabel} (${waiting})` : "Fájlok kiválasztása"}
          </button>
        </div>
      </div>
    </div>
  );
}
