import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarCheck, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, CircleCheck, Siren } from "lucide-react";
import { PageTitle } from "@/components/page-title";
import { SmartLink } from "@/components/smart/smart-link";
import { Panel, Pill, Skeleton, buttonClass } from "@/components/ui";
import { addDays, addMonths, dayKey, formatDay, formatMonth, formatShortDate, monthKey } from "@/lib/dates";
import { MONTH } from "@/lib/form";
import { requireUser } from "@/lib/session";
import { EVENT_KINDS, loadCalendar, type CalendarEvent, type EventKind } from "@/lib/smart";

export const metadata: Metadata = { title: "Határidőnaptár" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
const WEEKDAYS = ["H", "K", "Sze", "Cs", "P", "Szo", "V"];

export default function CalendarPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-8">
      <PageTitle eyebrow="Munka · Belső ellenőrzés" title="Határidőnaptár" accent="egy helyen.">
        A megállapítások és javaslatok intézkedési határidői, a pályázatok és mellékleteik határidői, a jogszabályok
        hatálybalépése és a digitalizált iratokból kiolvasott dátumok – egyetlen naptárban, a saját naptáradba is exportálhatóan.
      </PageTitle>
      <Suspense fallback={<Skeleton className="h-[44rem]" />}>
        <Calendar searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const left = (event: CalendarEvent) => (event.daysLeft < 0 ? `${-event.daysLeft} napja lejárt` : event.daysLeft === 0 ? "ma" : event.daysLeft === 1 ? "holnap" : `${event.daysLeft} nap múlva`);

function EventRow({ event }: { event: CalendarEvent }) {
  const late = !event.done && event.daysLeft < 0;
  const soon = !event.done && event.daysLeft >= 0 && event.daysLeft <= 7;
  return (
    <li>
      <SmartLink href={event.href} className="group flex w-full items-start gap-3 rounded-xl px-2 py-2.5 transition hover:bg-white/4">
        <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: EVENT_KINDS[event.kind].color, opacity: event.done ? 0.35 : 1 }} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-white/40 uppercase">{EVENT_KINDS[event.kind].label}</span>
            <span className="text-xs text-white/45">{formatShortDate(event.date)}</span>
          </span>
          <span className={`block [overflow-wrap:anywhere] font-medium group-hover:text-mint ${event.done ? "text-white/45 line-through decoration-white/25" : "text-white/90"}`}>{event.title}</span>
          {event.detail && <span className="mt-0.5 line-clamp-1 block text-xs text-white/45">{event.detail}</span>}
        </span>
        <span className={`mt-1 shrink-0 text-xs font-semibold tabular-nums ${event.done ? "text-mint/70" : late ? "text-red-300" : soon ? "text-amber-300" : "text-white/45"}`}>{event.done ? "kész" : left(event)}</span>
      </SmartLink>
    </li>
  );
}

async function Calendar({ searchParams }: { searchParams: SearchParams }) {
  const [, params] = await Promise.all([requireUser(), searchParams]);
  const now = new Date();
  const today = dayKey(now);
  const month = MONTH.test(one(params.honap)) ? one(params.honap) : monthKey(now);
  const kind = one(params.tipus);
  const all = await loadCalendar(now);
  const events = Object.hasOwn(EVENT_KINDS, kind) ? all.filter((event) => event.kind === kind) : all;

  const byDay = new Map<string, CalendarEvent[]>();
  for (const event of events) byDay.set(event.date, [...(byDay.get(event.date) ?? []), event]);

  // A hónap rácsa hétfővel kezdődő hetekben.
  const first = `${month}-01`;
  const offset = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((offset + daysInMonth) / 7) * 7 }, (_, index) => addDays(first, index - offset));

  const overdue = events.filter((event) => !event.done && event.daysLeft < 0).sort((a, b) => a.date.localeCompare(b.date));
  const upcoming = events.filter((event) => !event.done && event.daysLeft >= 0 && event.daysLeft <= 30);
  const inMonth = events.filter((event) => event.date.startsWith(month));
  const link = (next: { honap?: string; tipus?: string }) => {
    const query = new URLSearchParams();
    const target = { honap: month, tipus: kind, ...next };
    if (target.honap && target.honap !== monthKey(now)) query.set("honap", target.honap);
    if (target.tipus) query.set("tipus", target.tipus);
    const text = query.toString();
    return text ? `/naptar?${text}` : "/naptar";
  };
  const counts = Object.fromEntries((Object.keys(EVENT_KINDS) as EventKind[]).map((key) => [key, all.filter((event) => event.kind === key && !event.done).length])) as Record<EventKind, number>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={link({ tipus: "" })} aria-current={!kind ? "true" : undefined} className={`rounded-full border px-3.5 py-1.5 text-sm transition ${!kind ? "border-mint/50 bg-mint/15 text-mint-bright" : "border-white/10 bg-white/4 text-white/65 hover:border-white/25"}`}>
          Mind
        </Link>
        {(Object.keys(EVENT_KINDS) as EventKind[]).map((key) => (
          <Link
            key={key}
            href={link({ tipus: key })}
            aria-current={kind === key ? "true" : undefined}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition ${kind === key ? "border-mint/50 bg-mint/15 text-mint-bright" : "border-white/10 bg-white/4 text-white/65 hover:border-white/25"}`}
          >
            <span className="size-2 rounded-full" style={{ background: EVENT_KINDS[key].color }} />
            {EVENT_KINDS[key].label}
            <span className="text-xs text-white/40 tabular-nums">{counts[key]}</span>
          </Link>
        ))}
        <a href="/naptar/ics" download className={`${buttonClass("secondary", "sm")} ml-auto`} title="Az összes nyitott határidő letöltése naptárfájlként (Outlook, Google Naptár, Apple Naptár)">
          <CalendarPlus size={15} aria-hidden /> Export saját naptárba (.ics)
        </a>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="pg-panel rounded-3xl p-4 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="font-display text-xl font-semibold capitalize">{formatMonth(month)}</h2>
            <div className="flex items-center gap-1.5">
              <Link href={link({ honap: addMonths(month, -1) })} aria-label="Előző hónap" className={buttonClass("secondary", "sm")}>
                <ChevronLeft size={16} aria-hidden />
              </Link>
              <Link href={link({ honap: monthKey(now) })} className={buttonClass(month === monthKey(now) ? "ghost" : "secondary", "sm")}>
                Ma
              </Link>
              <Link href={link({ honap: addMonths(month, 1) })} aria-label="Következő hónap" className={buttonClass("secondary", "sm")}>
                <ChevronRight size={16} aria-hidden />
              </Link>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[0.65rem] font-semibold tracking-[0.12em] text-white/40 uppercase">
            {WEEKDAYS.map((day) => (
              <span key={day} className="py-1">{day}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((day) => {
              const list = byDay.get(day) ?? [];
              const outside = !day.startsWith(month);
              const weekend = [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
              const late = list.some((event) => !event.done && event.daysLeft < 0);
              return (
                <div
                  key={day}
                  className={`min-h-[4.75rem] rounded-xl border p-1.5 sm:min-h-24 ${day === today ? "border-mint/60 bg-mint/8" : late ? "border-red-400/25 bg-red-500/5" : "border-white/6 bg-white/2"} ${outside ? "opacity-35" : ""}`}
                >
                  <p className={`mb-1 text-right text-xs tabular-nums ${day === today ? "font-bold text-mint-bright" : weekend ? "text-white/30" : "text-white/55"}`}>{Number(day.slice(8))}</p>
                  <ul className="space-y-0.5">
                    {list.slice(0, 3).map((event) => (
                      <li key={event.id}>
                        <SmartLink
                          href={event.href}
                          title={`${EVENT_KINDS[event.kind].label}: ${event.title}${event.done ? " (kész)" : ""}`}
                          className={`flex w-full items-center gap-1 rounded-md px-1 py-0.5 text-[0.68rem] leading-tight transition hover:bg-white/10 ${event.done ? "text-white/35 line-through" : "text-white/85"}`}
                        >
                          <span className="size-1.5 shrink-0 rounded-full" style={{ background: EVENT_KINDS[event.kind].color }} />
                          <span className="hidden min-w-0 truncate sm:block">{event.title}</span>
                        </SmartLink>
                      </li>
                    ))}
                    {list.length > 3 && <li className="px-1 text-[0.65rem] text-white/40">+{list.length - 3}</li>}
                  </ul>
                </div>
              );
            })}
          </div>
          <div className="mt-5 border-t border-white/8 pt-4">
            <p className="text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">
              {formatMonth(month)} · {inMonth.length} határidő
            </p>
            {inMonth.length === 0 ? (
              <p className="mt-3 text-sm text-white/50">Ebben a hónapban nincs határidő.</p>
            ) : (
              <ul className="-mx-2 mt-2 divide-y divide-white/6">
                {inMonth.map((event) => (
                  <EventRow key={event.id} event={event} />
                ))}
              </ul>
            )}
          </div>
        </section>

        <div className="space-y-6">
          <Panel title="Lejárt, még nem teljesült" icon={Siren} action={overdue.length ? <Pill tone="error">{overdue.length}</Pill> : undefined}>
            {overdue.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-white/60">
                <CircleCheck size={16} aria-hidden className="text-mint" /> Nincs lejárt határidő.
              </p>
            ) : (
              <ul className="-mx-2 divide-y divide-white/6">
                {overdue.slice(0, 12).map((event) => (
                  <EventRow key={event.id} event={event} />
                ))}
                {overdue.length > 12 && <li className="px-2 pt-2 text-xs text-white/40">Még {overdue.length - 12} lejárt tétel.</li>}
              </ul>
            )}
          </Panel>
          <Panel title="Következő 30 nap" icon={CalendarCheck} action={upcoming.length ? <Pill tone="info">{upcoming.length}</Pill> : undefined}>
            {upcoming.length === 0 ? (
              <p className="text-sm text-white/55">A következő 30 napban nincs határidő.</p>
            ) : (
              <ul className="-mx-2 divide-y divide-white/6">
                {upcoming.slice(0, 15).map((event) => (
                  <EventRow key={event.id} event={event} />
                ))}
                {upcoming.length > 15 && <li className="px-2 pt-2 text-xs text-white/40">Még {upcoming.length - 15} tétel.</li>}
              </ul>
            )}
          </Panel>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-white/40">
            <CalendarDays size={14} aria-hidden className="mt-0.5 shrink-0" />
            Ma: {formatDay(today)}. A naptár magától töltődik: elég a megállapításnál, javaslatnál, pályázatnál határidőt megadni, vagy a jogszabálynál a hatálybalépést beírni.
          </p>
        </div>
      </div>
    </div>
  );
}
