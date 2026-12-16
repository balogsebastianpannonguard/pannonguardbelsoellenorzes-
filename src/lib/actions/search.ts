"use server";

import { searchEverything, type SearchResult } from "@/lib/search";
import { requireUser } from "@/lib/session";

/** Gyorskereső (a „/” billentyűvel nyíló ablak): kevés találat típusonként, hogy azonnal válaszoljon. */
export async function quickSearch(query: string): Promise<SearchResult> {
  await requireUser();
  if (typeof query !== "string") return { query: "", terms: [], hits: [], counts: {}, tookMs: 0 };
  return searchEverything(query.slice(0, 120), 4);
}
