"use client";

import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { KIND_ICON, KIND_LABEL, Marked, followHit } from "@/components/smart/quick-search";
import type { SearchHit } from "@/lib/search";

/** A keresőoldal találatlistája; a digitalizált iratok Pajzs „Iratok” fülét nyitják meg. */
export function SearchHits({ hits, terms }: { hits: SearchHit[]; terms: string[] }) {
  const router = useRouter();
  return (
    <ul className="space-y-2.5">
      {hits.map((hit) => {
        const Icon = KIND_ICON[hit.kind];
        return (
          <li key={`${hit.kind}:${hit.id}`}>
            <a
              href={hit.href.startsWith("pajzs:") ? "#" : hit.href}
              onClick={(event) => {
                event.preventDefault();
                followHit(hit.href, (href) => router.push(href));
              }}
              className="pg-card group flex items-start gap-3.5 rounded-2xl p-4"
            >
              <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-violet/15 text-violet-bright transition-colors group-hover:bg-mint/15 group-hover:text-mint">
                <Icon size={18} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold [overflow-wrap:anywhere] group-hover:text-mint">
                    <Marked text={hit.title} terms={terms} />
                  </span>
                  <span className="rounded-full bg-white/6 px-2 py-0.5 text-[0.65rem] font-semibold tracking-wide text-white/55 uppercase">{KIND_LABEL[hit.kind]}</span>
                </span>
                {hit.snippet && (
                  <span className="mt-1 line-clamp-3 block text-sm leading-relaxed text-white/60">
                    <Marked text={hit.snippet} terms={terms} />
                  </span>
                )}
                {hit.meta && <span className="mt-1.5 block text-xs text-white/40">{hit.meta}</span>}
              </span>
              <ArrowRight size={16} aria-hidden className="mt-3 shrink-0 text-white/20 transition group-hover:translate-x-0.5 group-hover:text-mint" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
