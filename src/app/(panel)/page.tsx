import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  FileText,
  FileUp,
  FolderKanban,
  Image as ImageIcon,
  Languages,
  Lightbulb,
  ListChecks,
  PartyPopper,
  Scale,
  SearchX,
  ShieldCheck,
  Siren,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Mascot } from "@/components/pajzs/mascot";
import { FocusStrip } from "@/components/smart/focus-strip";
import { Pill, Skeleton, type Tone } from "@/components/ui";
import { formatShortDate, formatStamp, greeting } from "@/lib/dates";
import { loadInsights } from "@/lib/insights";
import { sizeLabel } from "@/lib/library";
import { MODULES } from "@/lib/modules";
import { loadActivity, loadLibraryPulse } from "@/lib/overview";
import { countActiveSessions, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Áttekintés" };

type Control = { title: string; detail: string; refs: string; done: boolean };

// A felsorolt intézkedések a rendszerben ténylegesen megvalósított technikai védelmek;
// a hivatkozások az ISO/IEC 27001:2022 Annex A és az NIS2-irányelv 21. cikk (2) bekezdéséhez igazodnak.
function controls(mfaActive: boolean): Control[] {
  return [
    {
      title: "Többtényezős hitelesítés",
      detail: "Jelszó és időalapú (TOTP) kód a belépéshez, a kód csak egyszer használható.",
      refs: "ISO A.8.5 · NIS2 21(2)(j)",
      done: mfaActive,
    },
    {
      title: "Hozzáférés-kezelés",
      detail: "Csak meghívóval lehet fiókot nyitni; a visszavonás minden kérésnél azonnal érvényes.",
      refs: "ISO A.5.15, A.5.18 · NIS2 21(2)(i)",
      done: true,
    },
    {
      title: "Titkosítás és jelszóvédelem",
      detail: "Hitelesítő kulcsok AES-256-GCM-mel, jelszavak scrypt hash-sel tárolva.",
      refs: "ISO A.8.24 · NIS2 21(2)(h)",
      done: true,
    },
    {
      title: "Naplózás és nyomon követés",
      detail: "Regisztráció, belépés, hibás kód, zárolás és kijelentkezés naplózva, IP-vel és eszközzel.",
      refs: "ISO A.8.15 · NIS2 21(2)(b)",
      done: true,
    },
    {
      title: "Munkamenet- és brute force védelem",
      detail: "12 órás munkamenet, 60 perc tétlenség utáni lejárat, 8 hibás próbálkozás után zárolás.",
      refs: "ISO A.8.5, A.8.20 · NIS2 21(2)(g)",
      done: true,
    },
    {
      title: "Biztonságos webes környezet",
      detail: "CSP, HSTS, clickjacking- és MIME-védelem, noindex; élesben __Host- süti.",
      refs: "ISO A.8.26 · NIS2 21(2)(e)",
      done: true,
    },
    {
      title: "Adatkezelési cél és megőrzési idő",
      detail: "Az ellenőrzési adatok bevezetése előtt rögzítendő, és az adatkezelési tájékoztatóba kerül.",
      refs: "ISO A.5.34 · GDPR 30. cikk",
      done: false,
    },
    {
      title: "Incidenskezelési eljárás",
      detail: "A NIS2 szerinti korai jelzés (24 óra) felelőseinek és menetének írásba foglalása.",
      refs: "ISO A.5.24–A.5.26 · NIS2 23. cikk",
      done: false,
    },
  ];
}

const today = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric", weekday: "long" });

const SEVERITY_BAR: Record<string, string> = {
  kritikus: "bg-red-400",
  magas: "bg-amber-400",
  kozepes: "bg-violet-bright",
  alacsony: "bg-white/35",
};

const QUICK: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/dokumentumok", label: "Dokumentum feltöltése", icon: FileUp },
  { href: "/hianyossagok", label: "Megállapítás rögzítése", icon: SearchX },
  { href: "/forditas", label: "Fordítás", icon: Languages },
];

export default function OverviewPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const now = new Date();
  const [insights, pulse, activity, sessions] = await Promise.all([
    loadInsights(now),
    loadLibraryPulse(),
    loadActivity(user.session.userId, now),
    countActiveSessions(user.session.userId),
  ]);
  const { findings, tenders, recommendations, work, anomalies, legal } = insights;

  const list = controls(Boolean(user.totpEnabledAt));
  const done = list.filter((control) => control.done).length;
  const changedLaws = legal.filter((law) => law.state === "changed");
  const nextTender = tenders.items.find((item) => item.daysLeft >= 0) ?? tenders.items[0];
  const todo = anomalies.errors + anomalies.warnings;
  const maxSeverity = Math.max(1, ...findings.severity.map((item) => item.count));
  const maxTrend = Math.max(1, ...findings.trend.map((item) => item.count));
  const empty = findings.total + tenders.active + work.audits + work.datasets + work.translations + pulse.library + pulse.editor === 0;

  const counts: Record<string, { value: number; unit: string }> = {
    palyazatok: { value: tenders.active, unit: "aktív" },
    adatfeldolgozas: { value: work.datasets, unit: "állomány" },
    forditas: { value: work.translations, unit: "fordítás" },
    "ellenori-adatok": { value: work.audits, unit: "ellenőrzés" },
    hianyossagok: { value: findings.open, unit: "nyitott" },
    javaslatok: { value: recommendations.draft + recommendations.approved, unit: "javaslat" },
    jogszabalyok: { value: legal.length, unit: "figyelt" },
    dokumentumok: { value: pulse.library, unit: "irat" },
    szerkeszto: { value: pulse.editor, unit: "dokumentum" },
  };

  const heroOk = anomalies.errors === 0 && findings.overdue === 0 && changedLaws.length === 0;
  const heroLine = anomalies.errors
    ? `${anomalies.errors} sürgős teendő vár – nézzük át együtt!`
    : findings.overdue
      ? `${findings.overdue} határidő lejárt, érdemes ezzel kezdeni.`
      : changedLaws.length
        ? `${changedLaws.length} jogszabály változott – nézd meg, érint-e minket.`
        : empty
          ? "Szia! Kezdjük egy dokumentummal?"
          : "Minden rendben, szép munka!";

  const kpis: { label: string; value: string; note: string; icon: LucideIcon; rgb: string; share: number; href: string }[] = [
    {
      label: "Nyitott megállapítás",
      value: String(findings.open),
      note: findings.overdue ? `${findings.overdue} lejárt határidejű` : findings.open ? "Nincs lejárt határidő" : "Nincs nyitott megállapítás",
      icon: findings.overdue ? CircleAlert : SearchX,
      rgb: findings.overdue ? "252 211 77" : "110 231 183",
      share: findings.total ? (findings.open / findings.total) * 100 : 0,
      href: "/hianyossagok",
    },
    {
      label: "Aktív pályázat",
      value: String(tenders.active),
      note: nextTender
        ? nextTender.daysLeft < 0
          ? `Lejárt: ${formatShortDate(nextTender.deadline)}`
          : `Következő határidő: ${formatShortDate(nextTender.deadline)}`
        : "Nincs folyamatban lévő pályázat",
      icon: FolderKanban,
      rgb: nextTender && nextTender.daysLeft < 0 ? "252 211 77" : "167 139 250",
      share: nextTender ? nextTender.progress : 0,
      href: "/palyazatok",
    },
    {
      label: "Javaslat tervezetben",
      value: String(recommendations.draft),
      note: findings.open ? `A nyitottak ${recommendations.coveragePct}%-ához van javaslat` : `${recommendations.approved} jóváhagyott javaslat`,
      icon: Lightbulb,
      rgb: "94 234 212",
      share: recommendations.coveragePct,
      href: "/javaslatok",
    },
    {
      label: "Feltöltött irat",
      value: String(pulse.library),
      note: pulse.recent[0] ? `Legutóbb: ${formatStamp(pulse.recent[0].uploadedAt)}` : "Még nincs feltöltött irat",
      icon: FileText,
      rgb: "125 211 252",
      share: Math.min(100, pulse.library * 10),
      href: "/dokumentumok",
    },
  ];

  return (
    <div className="space-y-6 lg:space-y-8">
      {params.udv === "1" && (
        <div className="pg-rise flex items-center gap-4 rounded-2xl border border-mint/25 bg-linear-to-r from-mint/15 to-transparent p-5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-mint/20 text-mint">
            <PartyPopper size={22} aria-hidden />
          </span>
          <div>
            <p className="font-semibold">A fiókod elkészült, a hitelesítő aktív.</p>
            <p className="text-sm text-white/60">Innentől a belépéshez a jelszavad és a telefonod kódja is kell.</p>
          </div>
        </div>
      )}

      {/* Fejléc: üdvözlés, gyors műveletek, Pajzs és a nap állapota */}
      <section className="pg-hero pg-rise">
        <div className="absolute inset-0 overflow-hidden rounded-[2rem]" aria-hidden>
          <div className="pg-hero-aurora -top-28 right-[8%] size-[24rem] bg-violet/35" />
          <div className="pg-hero-aurora -bottom-36 left-[12%] size-[22rem] bg-mint/25 [animation-delay:-6s]" />
          <div className="pg-hero-aurora top-1/3 left-1/2 size-56 bg-violet-bright/15 [animation-delay:-10s]" />
          <div className="pg-dots absolute inset-0" />
          {[
            ["12%", "18%", "0s"],
            ["34%", "72%", "1.1s"],
            ["58%", "12%", "2.2s"],
            ["71%", "58%", "0.6s"],
            ["88%", "30%", "1.7s"],
            ["47%", "86%", "2.8s"],
          ].map(([left, top, delay]) => (
            <span key={left} className="pg-spark" style={{ left, top, animationDelay: delay }} />
          ))}
        </div>
        <div className="relative grid lg:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="p-7 sm:p-10 lg:p-12">
            <p className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-mint/25 bg-mint/8 px-3.5 py-1.5 text-[0.68rem] font-semibold tracking-[0.2em] text-mint-bright uppercase">
              <span className="relative flex size-2">
                <span className="pg-live absolute inset-0 rounded-full bg-mint" />
                <span className="relative size-2 rounded-full bg-mint" />
              </span>
              Belső ellenőrzés
              <span aria-hidden className="h-3 w-px bg-mint/30" />
              <span className="text-white/60">{today.format(now)}</span>
            </p>
            <h1 className="mt-6 font-display text-[2.75rem] leading-[1.02] font-semibold tracking-tight sm:text-6xl">
              <span className="text-white">{greeting(now)},</span>
              <br />
              <span className="pg-headline">{user.firstName}!</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/65">
              {empty
                ? "Itt látod majd egy helyen a teendőket, a határidőket és a megállapítások állását. Kezdd egy dokumentum feltöltésével vagy az első megállapítás rögzítésével."
                : todo
                  ? `Ma ${anomalies.errors ? `${anomalies.errors} sürgős teendő` : ""}${anomalies.errors && anomalies.warnings ? " és " : ""}${anomalies.warnings ? `${anomalies.warnings} figyelmeztetés` : ""} vár rád. Lent tételesen látod, mi a legfontosabb.`
                  : "Nincs sürgős teendő: minden határidő rendben, a megállapítások kézben vannak."}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {QUICK.map(({ href, label, icon: Icon }, index) => (
                <Link
                  key={href}
                  href={href}
                  className={
                    index === 0
                      ? "pg-button inline-flex h-12 items-center gap-2 rounded-2xl px-6 font-semibold"
                      : "inline-flex h-12 items-center gap-2 rounded-2xl border border-white/14 bg-white/5 px-5 font-medium text-white/85 backdrop-blur transition hover:-translate-y-0.5 hover:border-mint/40 hover:bg-white/10 hover:text-white"
                  }
                >
                  <Icon size={17} aria-hidden /> {label}
                </Link>
              ))}
            </div>
          </div>

          <div className="relative flex flex-col gap-6 border-t border-white/8 bg-ink-950/40 p-7 sm:p-8 lg:rounded-r-[2rem] lg:border-t-0 lg:border-l">
            <div className="flex items-end gap-3">
              <span className="relative shrink-0">
                <span aria-hidden className="absolute inset-2 rounded-full bg-mint/30 blur-2xl" />
                <span className="relative block">
                  <Mascot size={104} mood={heroOk ? "happy" : "idle"} float />
                </span>
              </span>
              <p className="pg-pop relative mb-5 rounded-2xl rounded-bl-md border border-mint/30 bg-ink-900/90 px-4 py-2.5 text-sm leading-snug text-white/90 shadow-xl shadow-black/40">
                {heroLine}
              </p>
            </div>
            <div className="flex items-center gap-5 rounded-2xl border border-white/8 bg-white/3 p-4">
              <Ring percent={findings.closedPct} id="closed" />
              <div className="min-w-0">
                <p className="text-[0.65rem] font-semibold tracking-[0.2em] text-white/40 uppercase">Lezárási arány</p>
                <p className="mt-1 font-display text-lg leading-tight font-semibold">{findings.total ? `${findings.total} megállapítás` : "Nincs megállapítás"}</p>
                <p className="text-sm text-white/50">{findings.total ? `${findings.open} nyitott vagy folyamatban` : "Az első rögzítése után látszik"}</p>
              </div>
            </div>
            <ul className="space-y-2.5 text-sm">
              <StatusLine ok={anomalies.errors === 0} label={anomalies.errors ? `${anomalies.errors} sürgős teendő` : "Nincs sürgős teendő"} />
              <StatusLine ok={findings.overdue === 0} label={findings.overdue ? `${findings.overdue} lejárt intézkedési határidő` : "Nincs lejárt határidő"} />
              <StatusLine ok={changedLaws.length === 0} label={changedLaws.length ? `${changedLaws.length} figyelt jogszabály változott` : legal.length ? "A figyelt jogszabályok változatlanok" : "Még nincs figyelt jogszabály"} />
            </ul>
          </div>
        </div>
      </section>

      {/* Mutatók */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ label, value, note, icon: Icon, rgb, share, href }, index) => (
          <Link key={label} href={href} className="pg-kpi pg-rise group block p-5" style={{ "--tone": rgb, animationDelay: `${0.08 + index * 0.06}s` } as React.CSSProperties}>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[0.68rem] font-semibold tracking-[0.16em] text-white/55 uppercase">{label}</p>
              <span className="pg-kpi-chip grid size-10 place-items-center rounded-xl">
                <Icon size={18} aria-hidden />
              </span>
            </div>
            <p className="pg-kpi-value mt-3 font-display text-6xl leading-none font-semibold tabular-nums" style={{ animationDelay: `${0.2 + index * 0.06}s` }}>
              {value}
            </p>
            <div className="mt-5 h-1 overflow-hidden rounded-full bg-white/8">
              <div className="pg-grow h-full rounded-full" style={{ width: `${Math.max(share, 4)}%`, background: `linear-gradient(90deg, rgb(${rgb} / 0.4), rgb(${rgb}))` }} />
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="truncate text-xs text-white/55">{note}</p>
              <ArrowUpRight size={15} aria-hidden className="shrink-0 text-white/30 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
            </div>
          </Link>
        ))}
      </div>

      {/* Teendők + határidők */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Glass
          title="Teendők"
          icon={ListChecks}
          action={
            todo > 0 ? (
              <span className="flex gap-1.5">
                {anomalies.errors > 0 && <Pill tone="error">{anomalies.errors} sürgős</Pill>}
                {anomalies.warnings > 0 && <Pill tone="warning">{anomalies.warnings} figyelmeztetés</Pill>}
              </span>
            ) : undefined
          }
        >
          {anomalies.items.length === 0 ? (
            <div className="grid place-items-center py-10 text-center">
              <span className="grid size-12 place-items-center rounded-2xl bg-mint/12 text-mint">
                <CircleCheck size={24} aria-hidden />
              </span>
              <p className="mt-3 font-semibold">Minden rendben</p>
              <p className="mt-1 max-w-sm text-sm text-white/50">Nincs lejárt határidő, hiányzó felelős vagy jóváhagyásra váró tétel.</p>
            </div>
          ) : (
            <>
              <ul className="-mx-2 divide-y divide-white/6">
                {anomalies.items.slice(0, 6).map((item, index) => (
                  <li key={`${item.href}-${index}`}>
                    <Link href={item.href} className="group flex items-start gap-3 rounded-xl px-2 py-3 transition hover:bg-white/4">
                      <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${item.level === "error" ? "bg-red-500/15 text-red-300" : "bg-amber-400/12 text-amber-300"}`}>
                        {item.level === "error" ? <Siren size={15} aria-hidden /> : <TriangleAlert size={15} aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-white/40 uppercase">{item.area}</span>
                          {item.date && <span className="text-xs text-white/35">{formatShortDate(item.date)}</span>}
                        </span>
                        <span className="block truncate font-medium text-white/90 group-hover:text-white">{item.title}</span>
                        <span className="mt-0.5 line-clamp-2 block text-sm text-white/50">{item.message}</span>
                      </span>
                      <ArrowRight size={15} aria-hidden className="mt-2 shrink-0 text-white/20 transition group-hover:translate-x-0.5 group-hover:text-mint" />
                    </Link>
                  </li>
                ))}
              </ul>
              {anomalies.items.length > 6 && (
                <p className="mt-3 flex items-center gap-1.5 border-t border-white/6 pt-3 text-xs text-white/45">
                  <Sparkles size={13} aria-hidden className="text-mint" /> Még {anomalies.items.length - 6} tétel: a teljes listát Pajzs „Teendő” fülén találod (jobb alsó sarok).
                </p>
              )}
            </>
          )}
        </Glass>

        <Glass title="Pályázati határidők" icon={CalendarClock} action={<Link href="/palyazatok" className="text-sm font-medium text-mint hover:text-mint-bright">Mind</Link>}>
          {tenders.items.length === 0 ? (
            <p className="py-6 text-center text-sm text-white/50">Nincs folyamatban lévő pályázat.</p>
          ) : (
            <ul className="space-y-4">
              {tenders.items.slice(0, 5).map((tender) => {
                const late = tender.daysLeft < 0;
                const soon = !late && tender.daysLeft <= 7;
                return (
                  <li key={tender.id}>
                    <Link href={`/palyazatok/${tender.id}`} className="group block">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="truncate text-sm font-medium group-hover:text-mint">{tender.name}</p>
                        <p className={`shrink-0 text-xs font-semibold tabular-nums ${late ? "text-red-300" : soon ? "text-amber-300" : "text-white/55"}`}>
                          {late ? `${-tender.daysLeft} napja lejárt` : tender.daysLeft === 0 ? "ma" : `${tender.daysLeft} nap`}
                        </p>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/8">
                        <div className={`pg-grow h-full rounded-full ${late ? "bg-red-400" : "bg-linear-to-r from-mint to-violet-bright"}`} style={{ width: `${Math.max(3, tender.progress)}%` }} />
                      </div>
                      <p className="mt-1.5 flex justify-between text-xs text-white/40">
                        <span>{formatShortDate(tender.deadline)}</span>
                        <span>{tender.progress}% kész{tender.missing ? ` · ${tender.missing} elem hiányzik` : ""}</span>
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Glass>
      </div>

      {/* Megállapítások + friss iratok + jogszabályok */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Glass title="Megállapítások" icon={TrendingUp} action={<Link href="/hianyossagok" className="text-sm font-medium text-mint hover:text-mint-bright">Megnyitás</Link>}>
          <p className="text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">Nyitottak súlyosság szerint</p>
          <ul className="mt-3 space-y-2.5">
            {findings.severity.map((item) => (
              <li key={item.key} className="grid grid-cols-[4.5rem_1fr_1.5rem] items-center gap-3 text-sm">
                <span className="text-white/60">{item.label}</span>
                <span className="h-2 overflow-hidden rounded-full bg-white/6">
                  <span className={`pg-grow block h-full rounded-full ${SEVERITY_BAR[item.key] ?? "bg-white/40"}`} style={{ width: `${item.count ? Math.max(6, (item.count / maxSeverity) * 100) : 0}%` }} />
                </span>
                <span className="text-right font-semibold tabular-nums">{item.count}</span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">Új megállapítások · 8 hét</p>
          <div className="mt-3 flex h-20 items-end gap-1.5" role="img" aria-label={`Új megállapítások hetente: ${findings.trend.map((item) => item.count).join(", ")}`}>
            {findings.trend.map((item, index) => (
              <div key={item.label} className="flex h-full flex-1 flex-col justify-end" title={`${item.label} hete: ${item.count}`}>
                {item.count ? (
                  <span className="pg-bar block rounded-t-sm bg-linear-to-t from-mint/50 to-mint-bright" style={{ height: `${Math.max(10, (item.count / maxTrend) * 100)}%`, animationDelay: `${index * 0.04}s` }} />
                ) : (
                  <span className="block h-0.5 rounded-full bg-white/8" />
                )}
              </div>
            ))}
          </div>
          <p className="mt-1.5 flex justify-between text-[0.65rem] text-white/35">
            <span>{findings.trend[0]?.label}</span>
            <span>ezen a héten</span>
          </p>
        </Glass>

        <Glass title="Legutóbbi iratok" icon={FileText} action={<Link href="/dokumentumok" className="text-sm font-medium text-mint hover:text-mint-bright">Mind</Link>}>
          {pulse.recent.length === 0 ? (
            <div className="grid place-items-center py-8 text-center">
              <p className="text-sm text-white/50">Még nincs feltöltött irat.</p>
              <Link href="/dokumentumok" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-mint hover:text-mint-bright">
                <FileUp size={15} aria-hidden /> Feltöltés
              </Link>
            </div>
          ) : (
            <ul className="-mx-2 space-y-0.5">
              {pulse.recent.map((doc) => (
                <li key={doc.id}>
                  <Link href={`/dokumentumok/${doc.id}`} className="group flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-white/4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet/15 text-violet-bright">
                      {doc.kind === "image" ? <ImageIcon size={16} aria-hidden /> : <FileText size={16} aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium group-hover:text-mint">{doc.name}</span>
                      <span className="block text-xs text-white/40">
                        {formatStamp(doc.uploadedAt)} · {sizeLabel(doc.size)}
                        {doc.ocr ? " · szövegfelismerés" : ""}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Glass>

        <Glass title="Jogszabályfigyelő" icon={Scale} action={<Link href="/jogszabalyok" className="text-sm font-medium text-mint hover:text-mint-bright">Megnyitás</Link>}>
          {legal.length === 0 ? (
            <p className="py-6 text-center text-sm text-white/50">Még nincs figyelt jogszabály.</p>
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <span className={`font-display text-4xl font-semibold tabular-nums ${changedLaws.length ? "text-amber-300" : "text-mint-bright"}`}>{changedLaws.length}</span>
                <span className="text-sm text-white/50">változott a(z) {legal.length} figyelt jogszabályból</span>
              </div>
              <ul className="mt-4 space-y-2">
                {(changedLaws.length ? changedLaws : legal).slice(0, 4).map((law) => (
                  <li key={law.id} className="flex items-start gap-2.5 text-sm">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${law.state === "changed" ? "bg-amber-300" : law.state === "error" ? "bg-red-400" : law.state === "same" ? "bg-mint" : "bg-white/25"}`} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-white/85">{law.name}</span>
                      <span className="block truncate text-xs text-white/40">
                        {law.cite}
                        {law.state === "changed" && law.changedAt ? ` · változott: ${formatShortDate(law.changedAt.slice(0, 10))}` : ""}
                        {law.state === "error" ? " · az ellenőrzés nem sikerült" : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Glass>
      </div>

      {/* Mai fókusz: legsürgősebb határidők és kockázati kép */}
      <Suspense fallback={<Skeleton className="h-64" />}>
        <FocusStrip />
      </Suspense>

      {/* Munkaterületek */}
      <section>
        <div className="mb-5">
          <p className="text-[0.68rem] font-semibold tracking-[0.2em] text-mint uppercase">Munkaterületek</p>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Minden eszköz egy helyen</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {MODULES.map(({ slug, number, icon: Icon, title, summary }, index) => {
            const count = counts[slug];
            return (
              <Link key={slug} href={`/${slug}`} className="pg-work pg-rise group relative flex flex-col overflow-hidden p-5" style={{ animationDelay: `${0.2 + index * 0.04}s` }}>
                <span aria-hidden className="pointer-events-none absolute -top-2 right-4 font-display text-[4.5rem] leading-none font-bold text-white/[0.035] transition-colors group-hover:text-mint/[0.09]">
                  {number}
                </span>
                <div className="relative flex items-center justify-between gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-linear-to-br from-violet/30 to-violet/10 text-violet-bright ring-1 ring-violet-bright/20 transition ring-inset group-hover:from-mint/25 group-hover:to-mint/5 group-hover:text-mint group-hover:ring-mint/25">
                    <Icon size={19} aria-hidden />
                  </span>
                </div>
                <p className="relative mt-4 leading-snug font-semibold">{title}</p>
                <p className="relative mt-1 line-clamp-2 flex-1 text-sm text-white/50">{summary}</p>
                <div className="relative mt-4 flex items-center justify-between border-t border-white/6 pt-3 text-xs">
                  <span className="text-white/45">
                    {count ? (
                      <>
                        <span className="font-semibold text-white/80 tabular-nums">{count.value}</span> {count.unit}
                      </>
                    ) : null}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-mint opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                    Megnyitás <ArrowRight size={13} aria-hidden />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Fiók és biztonság – összecsukva */}
      <details className="group pg-panel rounded-3xl">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-2 rounded-3xl p-5 select-none sm:p-6 [&::-webkit-details-marker]:hidden">
          <span className="grid size-8 place-items-center rounded-lg bg-mint/15 text-mint">
            <ShieldCheck size={16} aria-hidden />
          </span>
          <span className="font-display text-lg font-semibold">Fiók és biztonság</span>
          <Pill tone={(user.totpEnabledAt ? "ok" : "warning") satisfies Tone}>{user.totpEnabledAt ? "Kétlépcsős azonosítás aktív" : "Kétlépcsős azonosítás hiányzik"}</Pill>
          <span className="text-sm text-white/45">
            {done}/{list.length} intézkedés működik · {sessions} aktív munkamenet · {activity.failures ? `${activity.failures} hibás kísérlet (30 nap)` : "nincs hibás kísérlet"}
          </span>
          <ChevronDown size={18} aria-hidden className="ml-auto text-white/40 transition group-open:rotate-180" />
        </summary>
        <div className="border-t border-white/8 p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-white/55">
              ISO 27001 és NIS2 szerinti technikai alapintézkedések. Belépés az elmúlt 30 napban: {activity.logins30}
              {activity.previousLogin ? ` · előző: ${formatStamp(activity.previousLogin)}` : ""}.
            </p>
            <Link href="/biztonsag" className="inline-flex items-center gap-1.5 text-sm font-semibold text-mint hover:text-mint-bright">
              Biztonság oldal <ArrowRight size={14} aria-hidden />
            </Link>
          </div>
          <ul className="grid gap-3 md:grid-cols-2">
            {list.map(({ title, detail, refs, done: ok }) => (
              <li key={title} className={`flex gap-3 rounded-2xl border p-4 ${ok ? "border-white/8 bg-white/3" : "border-amber-300/20 bg-amber-300/5"}`}>
                <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${ok ? "bg-mint/15 text-mint" : "bg-amber-300/15 text-amber-300"}`}>
                  {ok ? <CircleCheck size={17} aria-hidden /> : <Siren size={17} aria-hidden />}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{title}</p>
                    <Pill tone={(ok ? "ok" : "warning") satisfies Tone}>{ok ? "Működik" : "Teendő"}</Pill>
                  </div>
                  <p className="mt-1 text-sm text-white/55">{detail}</p>
                  <p className="mt-1.5 text-[0.7rem] tracking-wide text-violet-bright/80">{refs}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </div>
  );
}

/** Fénylő szegélyű blokk címmel és ikonnal (a főoldal paneljei). */
function Glass({ title, icon: Icon, action, children }: { title: string; icon: LucideIcon; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="pg-glass min-w-0 p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 font-display text-lg font-semibold">
          <span className="grid size-9 place-items-center rounded-xl bg-linear-to-br from-mint/30 to-violet/20 text-mint-bright ring-1 ring-mint/25 ring-inset">
            <Icon size={17} aria-hidden />
          </span>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function StatusLine({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2.5">
      {ok ? <CircleCheck size={16} aria-hidden className="shrink-0 text-mint" /> : <CircleAlert size={16} aria-hidden className="shrink-0 text-amber-300" />}
      <span className={ok ? "text-white/65" : "font-medium text-white"}>{label}</span>
    </li>
  );
}

function Ring({ percent, id }: { percent: number; id: string }) {
  const radius = 34;
  const length = 2 * Math.PI * radius;
  return (
    <div className="relative grid size-24 shrink-0 place-items-center">
      <svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90" aria-hidden>
        <defs>
          <linearGradient id={`ring-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#6ee7b7" />
            <stop offset="1" stopColor="#a78bfa" />
          </linearGradient>
        </defs>
        <circle cx="40" cy="40" r={radius} fill="none" stroke="rgb(255 255 255 / 0.07)" strokeWidth="6" />
        {percent > 0 && <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          stroke={`url(#ring-${id})`}
          strokeWidth="6"
          strokeLinecap="round"
          className="pg-ring"
          style={{ "--len": length, strokeDasharray: `${(length * percent) / 100} ${length}` } as React.CSSProperties}
        />}
      </svg>
      <span className="font-display text-2xl font-semibold tabular-nums">
        {percent}
        <span className="text-sm text-white/45">%</span>
      </span>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-8">
      <div className="pg-skeleton h-80 rounded-[1.75rem]" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="pg-skeleton h-36 rounded-2xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="pg-skeleton h-72 rounded-3xl" />
        <div className="pg-skeleton h-72 rounded-3xl" />
      </div>
    </div>
  );
}
