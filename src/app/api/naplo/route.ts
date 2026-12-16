import type { NextRequest } from "next/server";
import { naploReceive } from "@/lib/naplo";

/** A böngészős követő ide küldi az eseményeket (központi tevékenységnapló). Válasza mindig üres. */
export async function POST(request: NextRequest) {
  const result = await naploReceive(request, request.cookies);
  return new Response(null, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
