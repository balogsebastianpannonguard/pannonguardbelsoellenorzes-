import type { Metadata } from "next";
import { Suspense } from "react";
import { Search, SearchX } from "lucide-react";
import { PageTitle } from "@/components/page-title";
import { SearchHits } from "@/components/smart/search-hits";
import { Empty, Input, Skeleton, buttonClass } from "@/components/ui";
import { SEARCH_KINDS, searchEverything, type SearchKind } from "@/lib/search";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Keresés" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default function SearchPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-8">
      <PageTitle eyebrow="Munka · Belső ellenőrzés" title="Keresés" accent="mindenben.">
        Egy mezőből kereshetsz a megállapítások, javaslatok, pályázatok, ellenőrzések, adatkészletek, fordítások, jogszabályok
        és a feltöltött iratok teljes szövege között. Az ékezet és a kis/nagybetű nem számít; a keresés a saját adatbázisban fut.
      </PageTitle>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Results({ searchParams }: { searchParams: SearchParams }) {
  const [, params] = await Promise.all([requireUser(), searchParams]);
  const query = one(params.q).trim().slice(0, 120);
  const result = query ? await searchEverything(query, 25) : null;

  return (
    <div className="space-y-6">
      <form method="get" className="pg-panel flex flex-wrap items-center gap-3 rounded-2xl p-4">
        <div className="relative min-w-0 flex-1">
          <Search size={17} aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-mint/80" />
          <Input name="q" defaultValue={query} maxLength={120} autoFocus={!query} placeholder="Pl. leltár, szolgálati igazolvány, Sodexo, túlóra…" aria-label="Keresőkifejezés" className="pl-10" />
        </div>
        <button type="submit" className={buttonClass("primary")}>
          <Search size={16} aria-hidden /> Keresés
        </button>
      </form>

      {!result ? (
        <Empty icon={Search} title="Írd be, mit keresel" text="Több szó esetén mindegyiknek szerepelnie kell a találatban. Bárhol az oldalon a „/” billentyűvel is megnyithatod a gyorskeresőt." />
      ) : result.terms.length === 0 ? (
        <Empty icon={SearchX} title="Túl rövid keresőkifejezés" text="Legalább két karaktert írj be." />
      ) : result.hits.length === 0 ? (
        <Empty icon={SearchX} title={`Nincs találat erre: „${query}”`} text="Próbáld rövidebb szóval vagy a szó elejével (pl. „szerződ” megtalálja a szerződést és a szerződéseket is)." />
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/55">
            <span>
              <strong className="text-white">{result.hits.length}</strong> találat
            </span>
            {(Object.keys(SEARCH_KINDS) as SearchKind[])
              .filter((kind) => result.counts[kind])
              .map((kind) => (
                <span key={kind} className="rounded-full bg-white/6 px-2.5 py-0.5 text-xs text-white/60">
                  {SEARCH_KINDS[kind]}: {result.counts[kind]}
                </span>
              ))}
          </p>
          <SearchHits hits={result.hits} terms={result.terms} />
        </>
      )}
    </div>
  );
}
