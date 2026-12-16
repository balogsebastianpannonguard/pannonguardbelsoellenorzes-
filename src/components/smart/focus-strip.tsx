import Link from "next/link";
import { ArrowRight, CalendarDays, Flame, Repeat2, Target } from "lucide-react";
import { SearchLauncher } from "@/components/smart/quick-search";
import { SmartLink } from "@/components/smart/smart-link";
import { formatShortDate } from "@/lib/dates";
import { EVENT_KINDS, loadCalendar, loadRiskMap } from "@/lib/smart";

/** „Mai fókusz” az áttekintésen: a három legsürgősebb határidő, a legkockázatosabb terület és a visszatérő témák. */
export async function FocusStrip() {
  const now = new Date();
  const [events, risk] = await Promise.all([loadCalendar(now), loadRiskMap(now)]);
  const urgent = events
    .filter((event) => !event.done && event.daysLeft <= 14)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 4);
  const top = risk.areas.find((area) => area.open > 0);
  const recurring = risk.themes.filter((theme) => theme.recurred).length;

  return (
    <section className="pg-glass pg-rise p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 font-display text-lg font-semibold">
          <span className="grid size-9 place-items-center rounded-xl bg-linear-to-br from-mint/30 to-violet/20 text-mint-bright ring-1 ring-mint/25 ring-inset">
            <Target size={17} aria-hidden />
          </span>
          Mai fókusz
        </h2>
        <div className="w-full sm:w-72">
          <SearchLauncher />
        </div>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">
            <CalendarDays size={12} aria-hidden /> Legsürgősebb határidők
          </p>
          {urgent.length === 0 ? (
            <p className="mt-3 text-sm text-white/55">A következő két hétben nincs határidő, és lejárt tétel sincs.</p>
          ) : (
            <ul className="-mx-2 mt-2">
              {urgent.map((event) => (
                <li key={event.id}>
                  <SmartLink href={event.href} className="group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-sm transition hover:bg-white/4">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: EVENT_KINDS[event.kind].color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium group-hover:text-mint">{event.title}</span>
                      <span className="block text-xs text-white/40">
                        {EVENT_KINDS[event.kind].label} · {formatShortDate(event.date)}
                      </span>
                    </span>
                    <span className={`shrink-0 text-xs font-semibold tabular-nums ${event.daysLeft < 0 ? "text-red-300" : event.daysLeft <= 3 ? "text-amber-300" : "text-white/50"}`}>
                      {event.daysLeft < 0 ? `${-event.daysLeft} napja lejárt` : event.daysLeft === 0 ? "ma" : `${event.daysLeft} nap`}
                    </span>
                  </SmartLink>
                </li>
              ))}
            </ul>
          )}
          <Link href="/naptar" className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-mint hover:text-mint-bright">
            Határidőnaptár <ArrowRight size={14} aria-hidden />
          </Link>
        </div>
        <div className="rounded-2xl border border-white/8 bg-white/3 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] text-white/40 uppercase">
            <Flame size={12} aria-hidden /> Kockázati kép
          </p>
          {top ? (
            <>
              <p className="mt-2 text-sm text-white/55">Legkockázatosabb terület</p>
              <p className="font-display text-xl font-semibold [overflow-wrap:anywhere]">{top.area}</p>
              <p className="mt-1 text-xs leading-relaxed text-white/50">{top.why}</p>
            </>
          ) : (
            <p className="mt-2 text-sm text-white/55">Nincs nyitott megállapítás – a kockázati kép tiszta.</p>
          )}
          {recurring > 0 && (
            <p className="mt-3 flex items-center gap-2 rounded-xl border border-red-400/25 bg-red-500/8 px-3 py-2 text-xs text-red-100">
              <Repeat2 size={14} aria-hidden className="shrink-0" /> {recurring} téma lezárás után újra előjött
            </p>
          )}
          <Link href="/elemzes" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-mint hover:text-mint-bright">
            Kockázati térkép <ArrowRight size={14} aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}
