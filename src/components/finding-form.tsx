"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState, useTransition } from "react";
import { CalendarClock, Check, CopyCheck, LoaderCircle, Plus, Repeat2, Save, WandSparkles, X } from "lucide-react";
import { Feedback, Input, Label, Select, Textarea, buttonClass } from "@/components/ui";
import { createFinding, updateFinding } from "@/lib/actions/findings";
import { improveFinding, similarFindings, type ImprovedFinding, type SimilarFinding } from "@/lib/actions/smart";
import { addDays, dayKey, formatShortDate } from "@/lib/dates";
import { SEVERITIES, STATUSES, type AuditOption, type FindingRow, type Severity } from "@/lib/findings-meta";
import type { FormState } from "@/lib/form";
import { useKeepForm } from "@/components/use-keep-form";

/** A súlyossággal arányos, szokásos intézkedési határidő napokban. */
const DUE_DAYS: Record<Severity, number> = { kritikus: 7, magas: 30, kozepes: 60, alacsony: 90 };

export function FindingForm({
  finding,
  audits,
  hints,
  aiOn = false,
}: {
  finding?: FindingRow;
  audits: AuditOption[];
  /** A korábban használt területek és felelősök (kiegészítő lista gépeléskor). */
  hints?: { areas: string[]; owners: string[] };
  aiOn?: boolean;
}) {
  const edit = Boolean(finding);
  const [state, action, pending] = useActionState<FormState, FormData>(edit ? updateFinding : createFinding, {});
  const { ref: keepRef, onSubmit: keepSubmit } = useKeepForm(action, state);
  const listId = useId();

  const [severity, setSeverity] = useState<Severity>(finding?.severity ?? "kozepes");
  const [similar, setSimilar] = useState<SimilarFinding[]>([]);
  const [improved, setImproved] = useState<ImprovedFinding | null>(null);
  const [assistError, setAssistError] = useState<string>();
  const [assisting, startAssist] = useTransition();
  const lastChecked = useRef("");

  const field = (name: string) => keepRef.current?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
  const value = (name: string) => field(name)?.value ?? "";
  const fill = (name: string, next: string) => {
    const element = field(name);
    if (element) element.value = next;
  };

  /** A cím vagy a leírás elhagyásakor megnézzük, van-e már hasonló megállapítás (helyben, AI nélkül). */
  function checkSimilar() {
    const title = value("title").trim();
    const description = value("description").trim();
    const signature = `${title}\n${description}`;
    if (signature === lastChecked.current || title.length + description.length < 12) return;
    lastChecked.current = signature;
    similarFindings(title, description, finding?.id)
      .then(setSimilar)
      .catch(() => setSimilar([]));
  }

  function assist() {
    setAssistError(undefined);
    startAssist(async () => {
      const result = await improveFinding({ title: value("title"), description: value("description"), evidence: value("evidence") || undefined, area: value("area") || undefined });
      if (result.result) setImproved(result.result);
      else setAssistError(result.error ?? "A segéd most nem érhető el.");
    });
  }

  function accept() {
    if (!improved) return;
    fill("title", improved.title);
    fill("description", improved.description);
    fill("severity", improved.severity);
    setSeverity(improved.severity);
    setImproved(null);
  }

  const today = () => dayKey(new Date());

  return (
    <form ref={keepRef} onSubmit={keepSubmit} className="space-y-4">
      {finding && <input type="hidden" name="id" value={finding.id} />}
      <Label label="Cím">
        <Input name="title" required maxLength={160} defaultValue={finding?.title} placeholder="Pl. Hiányzó aláírás a leltárívon" onBlur={checkSimilar} />
      </Label>
      <Label label="Leírás" hint="Jó megállapítás: mi az elvárás (kritérium), mit találtál (tény), miért történt (ok), mi a következménye (hatás).">
        <Textarea name="description" required rows={4} maxLength={5000} defaultValue={finding?.description} onBlur={checkSimilar} />
      </Label>

      {aiOn && (
        <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <button type="button" onClick={assist} disabled={assisting} className={buttonClass("secondary", "sm")}>
            {assisting ? <LoaderCircle size={15} aria-hidden className="animate-spin" /> : <WandSparkles size={15} aria-hidden />}
            {assisting ? "Átfogalmazás…" : "Megfogalmazás-segéd"}
          </button>
          <span className="text-xs text-white/40">A nyers jegyzetet kritérium–tény–ok–hatás szerkezetbe rendezi. A beírt szöveg az AI-szolgáltatóhoz kerül; tényt nem tesz hozzá.</span>
        </div>
      )}
      {assistError && <p role="alert" className="text-xs text-red-300">{assistError}</p>}
      {improved && (
        <div className="pg-pop space-y-3 rounded-2xl border border-violet-bright/30 bg-violet/10 p-4">
          <p className="flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-violet-bright uppercase">
            <WandSparkles size={13} aria-hidden /> Javasolt megfogalmazás – ellenőrizd, mielőtt átveszed
          </p>
          <p className="font-semibold [overflow-wrap:anywhere]">{improved.title}</p>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-white/80">{improved.description}</p>
          <p className="text-xs text-white/55">
            Javasolt súlyosság: <strong className="text-white/85">{SEVERITIES[improved.severity]}</strong> – {improved.severityReason}
          </p>
          {improved.missing.length > 0 && (
            <div className="rounded-xl border border-amber-300/20 bg-amber-300/6 p-3">
              <p className="text-xs font-semibold text-amber-200">Amit még érdemes kideríteni:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-amber-100/80">
                {improved.missing.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={accept} className={buttonClass("primary", "sm")}>
              <Check size={15} aria-hidden /> Átvétel az űrlapba
            </button>
            <button type="button" onClick={() => setImproved(null)} className={buttonClass("ghost", "sm")}>
              <X size={15} aria-hidden /> Elvetés
            </button>
          </div>
        </div>
      )}

      {similar.length > 0 && (
        <div className="rounded-2xl border border-amber-300/25 bg-amber-300/6 p-3.5">
          <p className="flex items-center gap-2 text-xs font-semibold text-amber-200">
            {similar.some((item) => item.closed) ? <Repeat2 size={14} aria-hidden /> : <CopyCheck size={14} aria-hidden />}
            {similar.some((item) => item.closed) ? "Hasonló megállapítás korábban már volt – visszatérő hiányosság lehet:" : "Hasonló megállapítás már szerepel – nézd meg, nem kettős rögzítés-e:"}
          </p>
          <ul className="mt-1.5 space-y-1">
            {similar.map((item) => (
              <li key={item.id} className="text-sm">
                <Link href={`/hianyossagok/${item.id}`} target="_blank" className="text-white/85 underline decoration-white/25 underline-offset-2 hover:text-mint">
                  {item.title}
                </Link>{" "}
                <span className="text-xs text-white/45">
                  ({item.severity}, {item.status.toLowerCase()})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Label label="Bizonyíték" hint="Idézet, hivatkozás vagy a lelet helye. Nem kötelező.">
        <Textarea name="evidence" rows={2} maxLength={3000} defaultValue={finding?.evidence} className="min-h-16" />
      </Label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Label label="Súlyosság">
          <Select name="severity" defaultValue={finding?.severity ?? "kozepes"} onChange={(event) => setSeverity(event.target.value as Severity)}>
            {Object.entries(SEVERITIES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Label>
        {edit ? (
          <Label label="Állapot">
            <Select key={finding?.status} name="status" defaultValue={finding?.status}>
              {Object.entries(STATUSES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Label>
        ) : (
          <Label label="Terület">
            <Input name="area" maxLength={80} placeholder="Nem kötelező" list={`${listId}-areas`} autoComplete="off" />
          </Label>
        )}
        {edit && (
          <Label label="Terület">
            <Input name="area" maxLength={80} defaultValue={finding?.area} placeholder="Nem kötelező" list={`${listId}-areas`} autoComplete="off" />
          </Label>
        )}
        <Label label="Felelős">
          <Input name="owner" maxLength={80} defaultValue={finding?.owner} placeholder="Nem kötelező" list={`${listId}-owners`} autoComplete="off" />
        </Label>
        <Label label="Határidő">
          <Input name="dueDate" type="date" defaultValue={finding?.dueDate} />
        </Label>
        <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-white/45">
            <CalendarClock size={13} aria-hidden /> Gyors határidő:
          </span>
          {(Object.keys(DUE_DAYS) as Severity[])
            .sort((a, b) => DUE_DAYS[a] - DUE_DAYS[b])
            .map((key) => {
              const recommended = key === severity;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => fill("dueDate", addDays(today(), DUE_DAYS[key]))}
                  title={`${SEVERITIES[key]} súlyossághoz szokásos: ${DUE_DAYS[key]} nap (${formatShortDate(addDays(today(), DUE_DAYS[key]))})`}
                  className={`rounded-full border px-2.5 py-1 text-xs transition ${recommended ? "border-mint/50 bg-mint/15 font-semibold text-mint-bright" : "border-white/10 bg-white/4 text-white/60 hover:border-white/25 hover:text-white"}`}
                >
                  +{DUE_DAYS[key]} nap{recommended ? " · ajánlott" : ""}
                </button>
              );
            })}
        </div>
        <Label label="Ellenőrzés" className="sm:col-span-2">
          <Select name="auditId" defaultValue={finding?.auditId ?? ""}>
            <option value="">– nincs hozzárendelve –</option>
            {audits.map((audit) => (
              <option key={audit.id} value={audit.id}>
                {audit.name}
              </option>
            ))}
          </Select>
        </Label>
      </div>
      <datalist id={`${listId}-areas`}>
        {hints?.areas.map((area) => (
          <option key={area} value={area} />
        ))}
      </datalist>
      <datalist id={`${listId}-owners`}>
        {hints?.owners.map((owner) => (
          <option key={owner} value={owner} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Feedback error={state.error} message={state.ok ? state.message : undefined} />
        <button type="submit" disabled={pending} className={buttonClass("primary")}>
          {pending ? <LoaderCircle size={17} aria-hidden className="animate-spin" /> : edit ? <Save size={17} aria-hidden /> : <Plus size={17} aria-hidden />}
          {edit ? "Mentés" : "Megállapítás felvétele"}
        </button>
      </div>
    </form>
  );
}
