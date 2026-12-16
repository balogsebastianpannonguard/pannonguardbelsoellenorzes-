import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, CalendarClock, CircleAlert, ClipboardList, Flame, Gauge, Hourglass, Repeat2, Sparkles, Timer, TrendingDown, TrendingUp, Users, type LucideIcon } from "lucide-react";
import { PageTitle } from "@/components/page-title";
import { Empty, Panel, Pill, Skeleton, Stat } from "@/components/ui";
import { formatShortDate } from "@/lib/dates";
import { SEVERITIES, SEVERITY_ORDER, SEVERITY_TONE, STATUSES, STATUS_TONE, type Severity } from "@/lib/findings-meta";
import { requireUser } from "@/lib/session";
import { loadRiskMap, type RiskMap } from "@/lib/smart";

export const metadata: Metadata = { title: "Kockázati térkép" };

export default function RiskPage() {
  return (
    <div className="space-y-8">
      <PageTitle eyebrow="Munka · Belső ellenőrzés" title="Kockázati térkép" accent="és trendek.">
        Hol sűrűsödnek a hiányosságok, mi öregszik, kire mennyi teendő jut, és mely problémák térnek vissza. A kép a rögzített
        megállapításokból számolódik, AI nélkül – minden szám visszakövethető a Hiányosságok listájában.
      </PageTitle>
      <Suspense fallback={<Skeleton className="h-[48rem]" />}>
        <Risk />
      </Suspense>
    </div>
  );
}

const CELL: Record<Severity, string> = { kritikus: "248 113 113", magas: "251 191 36", kozepes: "167 139 250", alacsony: "110 231 183" };

/** A számokból összeállított, tényszerű olvasat – a legfontosabb három-négy mondat. */
function reading(risk: RiskMap): string[] {
  const lines: string[] = [];
  const top = risk.areas.find((area) => area.open > 0);
  if (top) {
    const share = risk.score ? Math.round((top.score / risk.score) * 100) : 0;
    lines.push(`A legnagyobb kockázat a(z) „${top.area}” területen van: ${top.why}${share >= 30 && risk.areas.filter((area) => area.open).length > 1 ? ` – ez a teljes kockázati pontszám ${share}%-a` : ""}.`);
  }
  const old = risk.aging[3];
  if (old.count) lines.push(`${old.count} megállapítás 90 napnál régebben nyitott${old.severe ? `, közülük ${old.severe} kritikus vagy magas súlyosságú` : ""} – ezeknél érdemes eszkalálni vagy a határidőt újratárgyalni.`);
  const recurring = risk.themes.filter((theme) => theme.recurred);
  if (recurring.length) lines.push(`${recurring.length} téma lezárás után újra előjött (pl. „${recurring[0].words.slice(0, 3).join(", ")}”): itt a tüneti kezelés helyett a kiváltó ok megszüntetése kell.`);
  else if (risk.themes.length) lines.push(`${risk.themes.length} témában több hasonló megállapítás is született – ezek összevont, rendszerszintű javaslattal hatékonyabban kezelhetők.`);
  if (risk.open) {
    if (risk.forecastWeeks) lines.push(`Az elmúlt 8 hét ütemében (hetente nettó ${risk.netPerWeek.toFixed(1).replace(".", ",")} lezárás) a nyitott állomány kb. ${risk.forecastWeeks} hét alatt fogyna el.`);
    else lines.push(risk.netPerWeek < 0 ? `Az elmúlt 8 hétben több megállapítás keletkezett, mint amennyi lezárult (hetente nettó ${Math.abs(risk.netPerWeek).toFixed(1).replace(".", ",")} növekedés): a nyitott állomány nő.` : "Az elmúlt 8 hétben a nyitott állomány nem csökkent: annyi megállapítás keletkezett, amennyi lezárult.");
  }
  const loaded = risk.owners.find((owner) => owner.owner !== "Nincs felelős" && owner.overdue >= 2);
  if (loaded) lines.push(`${loaded.owner} felelősnél ${loaded.overdue} lejárt határidejű tétel van (összesen ${loaded.open} nyitott) – egyeztetés vagy átcsoportosítás javasolt.`);
  if (!lines.length) lines.push("Nincs nyitott megállapítás: a kockázati kép tiszta.");
  return lines;
}

async function Risk() {
  await requireUser();
  const risk = await loadRiskMap(new Date());

  if (risk.total === 0) {
    return (
      <Empty
        icon={Flame}
        title="Még nincs miből térképet rajzolni"
        text="Amint megállapításokat rögzítesz (területtel, súlyossággal, határidővel), itt megjelenik a kockázati hőtérkép, az öregedés, a felelősök terhelése és a visszatérő témák."
        action={
          <Link href="/hianyossagok" className="inline-flex items-center gap-1.5 text-sm font-semibold text-mint hover:text-mint-bright">
            Megállapítás rögzítése <ArrowRight size={14} aria-hidden />
          </Link>
        }
      />
    );
  }

  const maxScore = Math.max(1, ...risk.areas.map((area) => area.score));
  const maxCell = Math.max(1, ...risk.areas.flatMap((area) => SEVERITY_ORDER.map((severity) => area.counts[severity])));
  const maxAging = Math.max(1, ...risk.aging.map((bucket) => bucket.count));
  const maxFlow = Math.max(1, ...risk.flow.flatMap((week) => [week.created, week.closed]));
  const gaps: { count: number; label: string; href: string; icon: LucideIcon }[] = [
    { count: risk.gaps.noRecommendation, label: "nyitott megállapítás javaslat nélkül", href: "/javaslatok", icon: Sparkles },
    { count: risk.gaps.noOwner, label: "nyitott megállapítás felelős nélkül", href: "/hianyossagok?status=nyitott", icon: Users },
    { count: risk.gaps.noDue, label: "nyitott megállapítás határidő nélkül", href: "/hianyossagok?status=nyitott", icon: CalendarClock },
    { count: risk.gaps.noEvidence, label: "kritikus vagy magas megállapítás bizonyíték nélkül", href: "/hianyossagok", icon: CircleAlert },
  ].filter((gap) => gap.count > 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Kockázati pontszám" value={risk.score} icon={Gauge} tone="text-amber-300" hint="Súlyosság × kor × késés, a nyitott tételekre" />
        <Stat label="Nyitott megállapítás" value={risk.open} icon={Flame} tone="text-white" hint={`${risk.total} rögzítettből`} />
        <Stat label="Lejárt határidejű" value={risk.overdue} icon={CalendarClock} tone={risk.overdue ? "text-red-300" : "text-mint-bright"} />
        <Stat label="Átlagos lezárási idő" value={risk.closure.avgDays === null ? "–" : `${risk.closure.avgDays} nap`} icon={Timer} tone="text-violet-bright" hint={risk.closure.medianDays === null ? "Még nincs lezárt tétel" : `Medián: ${Math.round(risk.closure.medianDays)} nap · ${risk.closure.closed} lezárt`} />
        <Stat label="Határidőre lezárva" value={risk.closure.onTimePct === null ? "–" : `${risk.closure.onTimePct}%`} icon={Hourglass} tone="text-mint-bright" hint={risk.closure.withDue ? `${risk.closure.withDue} határidős lezárt tételből` : "Nincs határidős lezárt tétel"} />
      </div>

      <section className="pg-glass p-5 sm:p-6">
        <h2 className="flex items-center gap-3 font-display text-lg font-semibold">
          <span className="grid size-9 place-items-center rounded-xl bg-linear-to-br from-mint/30 to-violet/20 text-mint-bright ring-1 ring-mint/25 ring-inset">
            <Sparkles size={17} aria-hidden />
          </span>
          Mit mondanak a számok?
        </h2>
        <ul className="mt-4 space-y-2.5">
          {reading(risk).map((line, index) => (
            <li key={index} className="flex gap-3 text-[0.95rem] leading-relaxed text-white/80">
              <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-mint" />
              {line}
            </li>
          ))}
        </ul>
        {gaps.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-white/8 pt-4">
            {gaps.map(({ count, label, href, icon: Icon }) => (
              <Link key={label} href={href} className="inline-flex items-center gap-2 rounded-full border border-amber-300/25 bg-amber-300/8 px-3.5 py-1.5 text-sm text-amber-100 transition hover:bg-amber-300/15">
                <Icon size={14} aria-hidden /> <strong className="tabular-nums">{count}</strong> {label}
              </Link>
            ))}
          </div>
        )}
      </section>

      <Panel title="Hőtérkép: nyitott megállapítások területenként" icon={Flame}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] border-separate border-spacing-y-1.5 text-sm">
            <thead className="text-left text-[0.68rem] tracking-[0.12em] text-white/45 uppercase">
              <tr>
                <th className="pr-3 pb-1 font-semibold">Terület</th>
                {SEVERITY_ORDER.map((severity) => (
                  <th key={severity} className="w-20 px-1 pb-1 text-center font-semibold">{SEVERITIES[severity]}</th>
                ))}
                <th className="w-16 px-2 pb-1 text-center font-semibold">Lejárt</th>
                <th className="pb-1 pl-3 font-semibold">Kockázati pontszám</th>
              </tr>
            </thead>
            <tbody>
              {risk.areas.map((area) => (
                <tr key={area.area}>
                  <td className="max-w-[14rem] pr-3 align-middle">
                    {area.area === "Nincs megadva" ? (
                      <span className="text-white/50 italic">{area.area}</span>
                    ) : (
                      <Link href={`/hianyossagok?area=${encodeURIComponent(area.area)}`} className="font-medium [overflow-wrap:anywhere] hover:text-mint">
                        {area.area}
                      </Link>
                    )}
                    <span className="block text-xs text-white/40">{area.why}</span>
                  </td>
                  {SEVERITY_ORDER.map((severity) => {
                    const count = area.counts[severity];
                    return (
                      <td key={severity} className="px-1 align-middle">
                        <span
                          className={`grid h-11 place-items-center rounded-xl text-base font-semibold tabular-nums ${count ? "text-white" : "text-white/15"}`}
                          style={{ background: count ? `rgb(${CELL[severity]} / ${0.18 + 0.5 * (count / maxCell)})` : "rgb(255 255 255 / 0.03)" }}
                          title={`${area.area} · ${SEVERITIES[severity]}: ${count}`}
                        >
                          {count || "·"}
                        </span>
                      </td>
                    );
                  })}
                  <td className={`px-2 text-center align-middle font-semibold tabular-nums ${area.overdue ? "text-red-300" : "text-white/25"}`}>{area.overdue || "–"}</td>
                  <td className="pl-3 align-middle">
                    <span className="flex items-center gap-3">
                      <span className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-white/6">
                        <span className="pg-grow block h-full rounded-full bg-linear-to-r from-amber-300 to-red-400" style={{ width: `${area.score ? Math.max(4, (area.score / maxScore) * 100) : 0}%` }} />
                      </span>
                      <span className="w-10 text-right font-semibold tabular-nums">{area.score}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-white/40">
          Pontszám: kritikus 10, magas 6, közepes 3, alacsony 1 pont; a tétel kora legfeljebb megduplázza (180 nap), a lejárt határidő másfélszerezi. A területre kattintva a szűrt lista nyílik meg.
        </p>
      </Panel>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title="Öregedés: mióta nyitottak" icon={Hourglass}>
          <ul className="space-y-3">
            {risk.aging.map((bucket, index) => (
              <li key={bucket.label} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 text-sm">
                <span className="text-white/60">{bucket.label}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-white/6">
                  <span className={`pg-grow block h-full rounded-full ${index === 3 ? "bg-red-400" : index === 2 ? "bg-amber-400" : index === 1 ? "bg-violet-bright" : "bg-mint"}`} style={{ width: `${bucket.count ? Math.max(5, (bucket.count / maxAging) * 100) : 0}%` }} />
                </span>
                <span className="text-right tabular-nums">
                  <strong>{bucket.count}</strong>
                  {bucket.severe > 0 && <span className="ml-1.5 text-xs text-amber-300">{bucket.severe} súlyos</span>}
                </span>
              </li>
            ))}
          </ul>
          {risk.oldest.length > 0 && (
            <>
              <p className="mt-5 text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">A legrégebben nyitottak</p>
              <ul className="-mx-2 mt-2">
                {risk.oldest.map((item) => (
                  <li key={item.id}>
                    <Link href={`/hianyossagok/${item.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2 text-sm transition hover:bg-white/4">
                      <span className="w-14 shrink-0 font-semibold text-amber-300 tabular-nums">{item.days} nap</span>
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      <Pill tone={SEVERITY_TONE[item.severity]}>{SEVERITIES[item.severity]}</Pill>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        <Panel title="Felelősök terhelése" icon={Users}>
          {risk.owners.length === 0 ? (
            <p className="text-sm text-white/55">Nincs nyitott megállapítás.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-[0.68rem] tracking-[0.12em] text-white/45 uppercase">
                <tr>
                  <th className="pb-2 font-semibold">Felelős</th>
                  <th className="pb-2 text-right font-semibold">Nyitott</th>
                  <th className="pb-2 text-right font-semibold">Súlyos</th>
                  <th className="pb-2 text-right font-semibold">Lejárt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {risk.owners.map((owner) => (
                  <tr key={owner.owner}>
                    <td className={`max-w-[12rem] truncate py-2 pr-3 ${owner.owner === "Nincs felelős" ? "text-amber-200 italic" : "font-medium"}`}>{owner.owner}</td>
                    <td className="py-2 text-right tabular-nums">{owner.open}</td>
                    <td className={`py-2 text-right tabular-nums ${owner.severe ? "text-amber-300" : "text-white/30"}`}>{owner.severe || "–"}</td>
                    <td className={`py-2 text-right font-semibold tabular-nums ${owner.overdue ? "text-red-300" : "text-white/30"}`}>{owner.overdue || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-4 text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">Keletkezett és lezárt · 8 hét</p>
          <div className="mt-3 flex h-24 items-end gap-2" role="img" aria-label={`Hetente keletkezett: ${risk.flow.map((week) => week.created).join(", ")}; lezárt: ${risk.flow.map((week) => week.closed).join(", ")}`}>
            {risk.flow.map((week) => (
              <div key={week.label} className="flex h-full flex-1 items-end justify-center gap-0.5" title={`${week.label} hete: ${week.created} keletkezett, ${week.closed} lezárt`}>
                <span className="pg-bar block w-1/2 rounded-t-sm bg-amber-300/80" style={{ height: `${week.created ? Math.max(8, (week.created / maxFlow) * 100) : 2}%` }} />
                <span className="pg-bar block w-1/2 rounded-t-sm bg-mint" style={{ height: `${week.closed ? Math.max(8, (week.closed / maxFlow) * 100) : 2}%` }} />
              </div>
            ))}
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/45">
            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-amber-300/80" /> keletkezett</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-mint" /> lezárt</span>
            <span className="ml-auto inline-flex items-center gap-1.5 text-white/60">
              {risk.netPerWeek > 0 ? <TrendingDown size={13} aria-hidden className="text-mint" /> : <TrendingUp size={13} aria-hidden className="text-amber-300" />}
              {risk.netPerWeek > 0 ? "az állomány fogy" : risk.netPerWeek < 0 ? "az állomány nő" : "az állomány stagnál"}
            </span>
          </p>
        </Panel>
      </div>

      <Panel title="Visszatérő és összefüggő témák" icon={Repeat2} action={risk.themes.some((theme) => theme.recurred) ? <Pill tone="error">{risk.themes.filter((theme) => theme.recurred).length} visszatérő</Pill> : undefined}>
        {risk.themes.length === 0 ? (
          <p className="text-sm text-white/55">Nem találtunk egymáshoz hasonló megállapításokat. Amint több hasonló tárgyú megállapítás születik, itt csoportosítva jelennek meg.</p>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {risk.themes.map((theme, index) => (
              <li key={index} className={`rounded-2xl border p-4 ${theme.recurred ? "border-red-400/25 bg-red-500/5" : "border-white/8 bg-white/3"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{theme.words.join(" · ") || "Hasonló megállapítások"}</p>
                  {theme.recurred && <Pill tone="error" icon={Repeat2}>Lezárás után újra előjött</Pill>}
                  <Pill tone="muted">{theme.count} megállapítás</Pill>
                  {theme.open > 0 && <Pill tone="warning">{theme.open} nyitott</Pill>}
                </div>
                {theme.areas.length > 0 && <p className="mt-1 text-xs text-white/45">Terület: {theme.areas.join(", ")}</p>}
                <ul className="mt-3 space-y-1">
                  {theme.items.map((item) => (
                    <li key={item.id}>
                      <Link href={`/hianyossagok/${item.id}`} className="group flex items-center gap-2.5 text-sm">
                        <span className="w-16 shrink-0 text-xs text-white/40 tabular-nums">{formatShortDate(item.createdAt.slice(0, 10))}</span>
                        <span className="min-w-0 flex-1 truncate text-white/80 group-hover:text-mint">{item.title}</span>
                        <Pill tone={STATUS_TONE[item.status]}>{STATUSES[item.status]}</Pill>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs leading-relaxed text-white/45">
                  {theme.recurred
                    ? "A korábbi intézkedés nem szüntette meg a kiváltó okot. Javaslat: gyökérok-elemzés és egy közös, rendszerszintű intézkedés."
                    : "Több hasonló megállapítás: érdemes összevont javaslatot írni, és a területet a következő ellenőrzési tervbe felvenni."}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {risk.audits.length > 0 && (
        <Panel title="Ellenőrzésenként" icon={ClipboardList}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[38rem] text-sm">
              <thead className="text-left text-[0.68rem] tracking-[0.12em] text-white/45 uppercase">
                <tr>
                  <th className="pb-2 font-semibold">Ellenőrzés</th>
                  <th className="pb-2 text-right font-semibold">Fájl</th>
                  <th className="pb-2 text-right font-semibold">Megállapítás</th>
                  <th className="pb-2 text-right font-semibold">Nyitott</th>
                  <th className="pb-2 text-right font-semibold">Súlyos</th>
                  <th className="w-40 pb-2 pl-4 font-semibold">Lezárva</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {risk.audits.map((audit) => (
                  <tr key={audit.id}>
                    <td className="max-w-[18rem] py-2.5 pr-3">
                      <Link href={`/ellenori-adatok/${audit.id}`} className="font-medium [overflow-wrap:anywhere] hover:text-mint">{audit.name}</Link>
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-white/70">{audit.files}</td>
                    <td className="py-2.5 text-right tabular-nums">
                      {audit.total ? <Link href={`/hianyossagok?audit=${audit.id}`} className="hover:text-mint">{audit.total}</Link> : <span className="text-white/30">–</span>}
                    </td>
                    <td className={`py-2.5 text-right tabular-nums ${audit.open ? "" : "text-white/30"}`}>{audit.open || "–"}</td>
                    <td className={`py-2.5 text-right tabular-nums ${audit.severe ? "text-amber-300" : "text-white/30"}`}>{audit.severe || "–"}</td>
                    <td className="py-2.5 pl-4">
                      {audit.total ? (
                        <span className="flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
                            <span className="block h-full rounded-full bg-linear-to-r from-mint to-violet-bright" style={{ width: `${audit.closedPct}%` }} />
                          </span>
                          <span className="w-9 text-right text-xs tabular-nums text-white/60">{audit.closedPct}%</span>
                        </span>
                      ) : (
                        <span className="text-xs text-white/35">még nincs megállapítás</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
