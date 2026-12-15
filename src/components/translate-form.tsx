"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, KeyRound, Languages, LoaderCircle, UploadCloud } from "lucide-react";
import { Feedback, Label, Select, Textarea, buttonClass } from "@/components/ui";
import { translateDocument } from "@/lib/actions/translate";
import type { FormState } from "@/lib/form";
import { LANGUAGES, TONES } from "@/lib/translations-meta";
import { useKeepForm, uploadTooBig } from "@/components/use-keep-form";

export function TranslateForm({ aiOn, deeplOn }: { aiOn: boolean; deeplOn: boolean }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<FormState, FormData>(translateDocument, {});
  const { ref: keepRef, onSubmit: keepSubmit, clientError, clearClientError } = useKeepForm(action, state, { check: uploadTooBig });
  const [fileName, setFileName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Minden eredményre csak egyszer navigálunk: az oldalra visszatérve (megőrzött nézet) ne dobjon újra a fordításra.
  const handled = useRef<FormState>(state);
  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.ok && state.id) router.push(`/forditas/${state.id}`);
  }, [state, router]);

  return (
    <form ref={keepRef} onSubmit={keepSubmit} className="space-y-4">
      {!aiOn && !deeplOn && (
        <div className="flex gap-3 rounded-2xl border border-amber-300/25 bg-amber-300/8 p-4 text-sm text-amber-100">
          <KeyRound size={18} aria-hidden className="mt-0.5 shrink-0 text-amber-300" />
          <p>
            A fordításhoz a szerveren <strong>DEEPL_API_KEY</strong> (fordítás) és <strong>ANTHROPIC_API_KEY</strong> (ellenőrzés,
            csevegés) szükséges. Add meg a kulcsokat a környezeti változók között, és utána a küldés működni fog.
          </p>
        </div>
      )}
      <Label label="Fordítandó szöveg" hint="Másold be a szöveget, vagy tölts fel dokumentumot lent. Legfeljebb 30 000 karakter.">
        <Textarea name="source" rows={9} placeholder="Ide írhatod vagy másolhatod a szöveget…" />
      </Label>

      <label
        className={`flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-4 transition ${
          fileName ? "border-mint/40 bg-mint/5" : "border-white/15 hover:border-white/30"
        }`}
      >
        <UploadCloud size={22} aria-hidden className="shrink-0 text-mint" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{fileName || "Dokumentum feltöltése (PDF, Word, TXT)"}</span>
          <span className="block text-xs text-white/45">Ha fájlt választasz, az felülírja a beírt szöveget. Legfeljebb 4 MB.</span>
        </span>
        <input
          ref={inputRef}
          name="file"
          type="file"
          accept=".pdf,.docx,.txt"
          className="sr-only"
          onChange={(event) => {
            setFileName(event.target.files?.[0]?.name ?? "");
            clearClientError();
          }}
        />
        {fileName && (
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault();
              if (inputRef.current) inputRef.current.value = "";
              setFileName("");
              clearClientError();
            }}
            className="text-xs text-white/50 underline hover:text-white"
          >
            Eltávolítás
          </button>
        )}
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <Label label="Célnyelv" hint="A forrásnyelvet az AI felismeri.">
          <Select name="target" defaultValue="hu">
            {Object.entries(LANGUAGES).map(([code, name]) => (
              <option key={code} value={code}>
                {name[0].toUpperCase() + name.slice(1)}
              </option>
            ))}
          </Select>
        </Label>
        <Label label="Hangnem">
          <Select name="tone" defaultValue="hivatalos">
            {Object.entries(TONES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </Select>
        </Label>
      </div>

      <p className="text-xs text-white/45">
        {deeplOn
          ? "A szöveget a DeepL (Pro) fordítja, a szakszavak ellenőrzéséhez pedig az Anthropic Claude-hoz kerül. Egyik szolgáltató sem tanít rajta modellt; az átadás a tevékenységnaplóba kerül."
          : "A szöveg a fordításhoz az Anthropic Claude-hoz kerül. A szolgáltató nem tanít rajta modellt, és 30 napon belül törli; az átadás a tevékenységnaplóba kerül."}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Feedback error={clientError ?? state.error} />
        <button type="submit" disabled={pending || !(aiOn || deeplOn)} className={buttonClass("primary")}>
          {pending ? <LoaderCircle size={17} aria-hidden className="animate-spin" /> : fileName ? <FileUp size={17} aria-hidden /> : <Languages size={17} aria-hidden />}
          {pending ? "Fordítás…" : "Fordítás"}
        </button>
      </div>
    </form>
  );
}
