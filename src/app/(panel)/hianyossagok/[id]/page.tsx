import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, CircleCheck, CircleDashed, Clock, FileSearch, FileText, Gauge, Lightbulb, Link2, Pencil, Repeat2, Scale } from "lucide-react";
import { DeleteFindingButton } from "@/components/finding-actions";
import { FindingForm } from "@/components/finding-form";
import { PageTitle } from "@/components/page-title";
import { RecommendationGenerate } from "@/components/recommendation-actions";
import { Panel, Pill, Skeleton } from "@/components/ui";
import { aiAvailable } from "@/lib/ai";
import { formatStamp } from "@/lib/dates";
import { getFindingRow, listAuditOptions } from "@/lib/findings";
import { SEVERITIES, SEVERITY_TONE, SOURCES, STATUSES, STATUS_TONE } from "@/lib/findings-meta";
import { listRecommendationsFor } from "@/lib/recommendations";
import { PRIORITIES, REC_STATUSES, REC_TONE } from "@/lib/recommendations-meta";
import { requireUser } from "@/lib/session";
import { formHints, loadFindingInsights } from "@/lib/smart";

export const metadata: Metadata = { title: "Megállapítás" };
export const maxDuration = 120;

export default function FindingPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="space-y-8">
      <Link href="/hianyossagok" className="inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft size={15} aria-hidden /> Hiányosságok
      </Link>
      <Suspense fallback={<Skeleton className="h-[36rem]" />}>
        <Detail params={params} />
      </Suspense>
    </div>
  );
}

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }] = await Promise.all([params, requireUser()]);
  const [finding, audits] = await Promise.all([getFindingRow(id), listAuditOptions()]);
  if (!finding) notFound();
  const [recommendations, insights, hints] = await Promise.all([listRecommendationsFor(finding.id), loadFindingInsights(finding.id, new Date()), formHints()]);
  const done = insights ? insights.checks.filter((check) => check.done).length : 0;
  const quality = insights ? Math.round((done / insights.checks.length) * 100) : 0;
  const missing = insights ? insights.checks.filter((check) => !check.done) : [];
  const active = finding.status === "nyitott" || finding.status === "folyamatban";

  return (
    <div className="space-y-6">
      <PageTitle eyebrow={`Megállapítás · ${SOURCES[finding.source]}`} title={finding.title}>
        <span className="flex flex-wrap items-center gap-2">
          <Pill tone={SEVERITY_TONE[finding.severity]}>{SEVERITIES[finding.severity]}</Pill>
          <Pill tone={STATUS_TONE[finding.status]}>{STATUSES[finding.status]}</Pill>
          <span className="text-sm text-white/45">Felvette: {finding.createdBy} · {formatStamp(new Date(finding.createdAt))}</span>
          {insights && active && (
            <span className="text-sm text-white/45">
              · {insights.ageDays} napja nyitott
              {insights.dueInDays !== null && (
                <span className={insights.dueInDays < 0 ? "font-semibold text-red-300" : insights.dueInDays <= 7 ? "font-semibold text-amber-300" : ""}>
                  {" "}· {insights.dueInDays < 0 ? `a határidő ${-insights.dueInDays} napja lejárt` : insights.dueInDays === 0 ? "ma jár le" : `${insights.dueInDays} nap van hátra`}
                </span>
              )}
            </span>
          )}
        </span>
      </PageTitle>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          {finding.evidence && (
            <Panel title="Bizonyíték" icon={FileText}>
              <p className="border-l-2 border-mint/40 pl-3 text-sm leading-relaxed whitespace-pre-wrap text-white/70">{finding.evidence}</p>
            </Panel>
          )}
          <Panel title="Szerkesztés" icon={Pencil}>
            <FindingForm finding={finding} audits={audits} hints={hints} aiOn={aiAvailable()} />
          </Panel>
          <Panel title="Javaslatok" icon={Lightbulb} action={<RecommendationGenerate findingId={finding.id} aiOn={aiAvailable()} />}>
            {recommendations.length === 0 ? (
              <p className="text-sm text-white/55">Ehhez a megállapításhoz még nincs javaslat.</p>
            ) : (
              <ul className="space-y-2">
                {recommendations.map((rec) => (
                  <li key={rec.id}>
                    <Link href={`/javaslatok/${rec.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/3 px-4 py-3 transition hover:border-mint/40">
                      <span className="min-w-0 truncate font-medium">{rec.title}</span>
                      <span className="flex shrink-0 gap-2">
                        <Pill tone="muted">{PRIORITIES[rec.priority]}</Pill>
                        <Pill tone={REC_TONE[rec.status]}>{REC_STATUSES[rec.status]}</Pill>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          {insights && (
            <Panel title="Teljesség" icon={Gauge} action={<Pill tone={quality >= 80 ? "ok" : quality >= 50 ? "warning" : "error"}>{quality}%</Pill>}>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
                <div className="pg-grow h-full rounded-full bg-linear-to-r from-mint to-violet-bright" style={{ width: `${Math.max(4, quality)}%` }} />
              </div>
              <ul className="mt-4 space-y-2">
                {insights.checks.map((check) => (
                  <li key={check.key} className="flex items-start gap-2.5 text-sm">
                    {check.done ? <CircleCheck size={16} aria-hidden className="mt-0.5 shrink-0 text-mint" /> : <CircleDashed size={16} aria-hidden className="mt-0.5 shrink-0 text-amber-300" />}
                    <span className="min-w-0">
                      <span className={check.done ? "text-white/60" : "font-medium text-white"}>{check.label}</span>
                      {!check.done && <span className="mt-0.5 block text-xs leading-snug text-white/45">{check.tip}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {missing.length === 0 && <p className="mt-3 text-xs text-mint/80">A megállapítás minden eleme megvan – jelentésbe emelhető.</p>}
              {insights.ownerHint && (
                <p className="mt-3 rounded-xl border border-white/8 bg-white/3 px-3 py-2 text-xs text-white/60">
                  Tipp: a(z) „{finding.area}” terület korábbi megállapításainál a felelős jellemzően <strong className="text-white/85">{insights.ownerHint}</strong> volt.
                </p>
              )}
            </Panel>
          )}
          {insights && (insights.similar.length > 0 || insights.sources.length > 0 || insights.laws.length > 0) && (
            <Panel title="Összefüggések" icon={Link2}>
              {insights.similar.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">
                    <Repeat2 size={12} aria-hidden /> Hasonló megállapítások
                  </p>
                  <ul className="mt-2 space-y-2">
                    {insights.similar.map((item) => (
                      <li key={item.id}>
                        <Link href={`/hianyossagok/${item.id}`} className="block rounded-xl border border-white/8 bg-white/3 px-3 py-2 transition hover:border-mint/40">
                          <span className="block text-sm leading-snug font-medium [overflow-wrap:anywhere]">{item.title}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-white/45">
                            <Pill tone={STATUS_TONE[item.status]}>{STATUSES[item.status]}</Pill>
                            <span>közös: {item.words.join(", ")}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {insights.similar.some((item) => item.closed) && active && (
                    <p className="mt-2 text-xs leading-snug text-amber-200/90">Volt már lezárt hasonló megállapítás: ez visszatérő hiányosság lehet. A javaslatnál a kiváltó okra érdemes célozni.</p>
                  )}
                </div>
              )}
              {insights.sources.length > 0 && (
                <div className={insights.similar.length ? "mt-5" : ""}>
                  <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">
                    <FileSearch size={12} aria-hidden /> Kapcsolódó feltöltött iratok
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {insights.sources.map((source) => (
                      <li key={source.href}>
                        <Link href={source.href} className="group flex items-start gap-2 text-sm">
                          <FileText size={15} aria-hidden className="mt-0.5 shrink-0 text-violet-bright" />
                          <span className="min-w-0">
                            <span className="block [overflow-wrap:anywhere] text-white/85 group-hover:text-mint">{source.name}</span>
                            <span className="block text-xs text-white/40">
                              {source.kind} · említi: {source.words.join(", ")}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {insights.laws.length > 0 && (
                <div className={insights.similar.length || insights.sources.length ? "mt-5" : ""}>
                  <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">
                    <Scale size={12} aria-hidden /> Valószínűleg érintett jogszabály
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {insights.laws.map((law) => (
                      <li key={law.id}>
                        <Link href="/jogszabalyok" className="group flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                          <span className="text-white/85 group-hover:text-mint">{law.name}</span>
                          <span className="text-xs text-white/40">{law.cite}</span>
                          {law.changed && <Pill tone="warning">változott</Pill>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs leading-snug text-white/35">A szóhasználat alapján becsült kapcsolat – a pontos jogszabályhelyet neked kell megadnod.</p>
                </div>
              )}
            </Panel>
          )}
          <Panel title="Változásnapló" icon={Clock}>
            <ol className="space-y-3">
              {[...finding.history].reverse().map((entry, index) => (
                <li key={`${entry.at}-${index}`} className="text-sm">
                  <p>{entry.action}</p>
                  <p className="text-xs text-white/40">{entry.by} · {formatStamp(new Date(entry.at))}</p>
                </li>
              ))}
            </ol>
          </Panel>
          <DeleteFindingButton id={finding.id} />
        </div>
      </div>
    </div>
  );
}
