"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileSignature, LoaderCircle, Sparkles } from "lucide-react";
import { buttonClass } from "@/components/ui";
import { buildAuditReport } from "@/lib/actions/smart";

/** Ellenőrzési jelentés egy kattintással: szerkeszthető dokumentum a PannonGuard szerkesztőben. */
export function ReportButton({ auditId, aiOn, findingCount }: { auditId: string; aiOn: boolean; findingCount: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"plain" | "ai">();
  const [error, setError] = useState<string>();

  function run(withAi: boolean) {
    setError(undefined);
    setMode(withAi ? "ai" : "plain");
    start(async () => {
      const result = await buildAuditReport(auditId, withAi);
      if (result.id) router.push(`/szerkeszto/${result.id}`);
      else setError(result.error ?? "A jelentés most nem készíthető el.");
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed text-white/60">
        Az ellenőrzés adataiból, a feltöltött fájlok listájából, a {findingCount} megállapításból és a hozzájuk tartozó javaslatokból kész szerkezetű jelentés
        készül: vezetői összefoglaló, tárgy és módszer, megállapítások, intézkedési terv, aláírásblokk. A szerkesztőben szabadon átírható, majd Word- vagy
        PDF-fájlként menthető.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => run(false)} disabled={pending} className={buttonClass("primary")}>
          {pending && mode === "plain" ? <LoaderCircle size={17} aria-hidden className="animate-spin" /> : <FileSignature size={17} aria-hidden />}
          Jelentés készítése
        </button>
        {aiOn && findingCount > 0 && (
          <button type="button" onClick={() => run(true)} disabled={pending} className={buttonClass("secondary")} title="A vezetői összefoglaló szövegét az AI fogalmazza meg a megállapításokból">
            {pending && mode === "ai" ? <LoaderCircle size={17} aria-hidden className="animate-spin" /> : <Sparkles size={17} aria-hidden />}
            AI-összefoglalóval
          </button>
        )}
      </div>
      {aiOn && findingCount > 0 && <p className="text-xs text-white/40">Az „AI-összefoglalóval” gomb a megállapítások és javaslatok szövegét elküldi az AI-szolgáltatónak. A sima jelentés AI nélkül, helyben készül.</p>}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </div>
  );
}
