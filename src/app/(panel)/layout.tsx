import type { ReactNode } from "react";
import { Suspense } from "react";
import { ShieldCheck } from "lucide-react";
import { Backdrop, Brand } from "@/components/brand";
import { Pajzs } from "@/components/pajzs/pajzs";
import { aiAvailable } from "@/lib/ai";
import { askAssistant, assistantBriefing, assistantInsights, assistantLegalCheck, digitizeDocuments } from "@/lib/actions/assistant";
import { myTickets, submitTicket } from "@/lib/actions/tickets";
import { SidebarNav } from "@/components/sidebar-nav";
import { QuickSearch, SearchLauncher } from "@/components/smart/quick-search";
import { UserCard, UserCardSkeleton } from "@/components/user-card";
import { WhatsNew } from "@/components/whats-new";

// Pajzs műveletei (csevegés, iratdigitalizálás, jogszabály-ellenőrzés) bármelyik oldalról indulhatnak.
export const maxDuration = 120;

export default function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-dvh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <Backdrop />

      <aside className="sticky top-0 z-10 hidden h-dvh flex-col border-r print:hidden border-white/8 bg-ink-900/70 p-5 backdrop-blur-xl lg:flex">
        <div className="border-b border-white/8 pb-5">
          <Brand />
        </div>
        <div className="mt-4">
          <SearchLauncher />
        </div>
        <div className="-mx-2 mt-5 min-h-0 flex-1 overflow-y-auto px-2 pb-4 [scrollbar-width:thin]">
          <SidebarNav />
        </div>

        <div className="space-y-3 border-t border-white/8 pt-4">
          <p className="flex items-center gap-2 rounded-xl border border-mint/15 bg-mint/6 px-3 py-2 text-xs text-mint-bright/80">
            <ShieldCheck size={14} aria-hidden className="shrink-0 text-mint" /> Védett munkamenet · kétlépcsős azonosítás
          </p>
          <div className="rounded-2xl border border-white/8 bg-white/3 p-2.5">
            <Suspense fallback={<UserCardSkeleton />}>
              <UserCard />
            </Suspense>
          </div>
        </div>
      </aside>

      <div className="relative min-w-0">
        <header className="sticky top-0 z-10 border-b print:hidden border-white/8 bg-ink-900/80 backdrop-blur-xl lg:hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-3">
            <Brand />
            <span className="flex items-center gap-2">
              <SearchLauncher compact />
              <Suspense fallback={<span className="pg-skeleton size-10 rounded-full" />}>
                <UserCard compact />
              </Suspense>
            </span>
          </div>
          <div className="px-3 pb-2">
            <SidebarNav compact />
          </div>
        </header>
        <main className="mx-auto max-w-[78rem] px-5 py-8 pb-28 sm:px-8 lg:px-10 lg:py-10 lg:pb-28">{children}</main>
      </div>
      <QuickSearch />
      <WhatsNew />
      <Pajzs
        aiOn={aiAvailable()}
        api={{
          ask: askAssistant,
          briefing: assistantBriefing,
          insights: assistantInsights,
          digitize: digitizeDocuments,
          legalCheck: assistantLegalCheck,
          ticket: submitTicket,
          tickets: myTickets,
        }}
      />
    </div>
  );
}
