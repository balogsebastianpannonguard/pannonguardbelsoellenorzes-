import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { naploRequest } from "@/lib/naplo";
import { SESSION_COOKIE, validateSessionToken } from "@/lib/session";

// Ezek az oldalak belépés nélkül (vagy köztes munkamenettel) is elérhetők; a jogosultságot maguk ellenőrzik.
const PUBLIC_PATHS = ["/login", "/regisztracio", "/ketfaktor"];
// A jelszó-visszaállító link belépve és kilépve is megnyitható (az e-mailből érkezik).
const RESET_PATH = "/jelszo-visszaallitas";

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  // Központi tevékenységnapló (Logok modul): a fogadó végpont belépés nélkül is elérhető (a küldőt maga azonosítja),
  // minden más módosító kérés és oldalletöltés pedig a válasz késleltetése nélkül naplózódik.
  if (request.nextUrl.pathname === "/api/naplo") return NextResponse.next();
  naploRequest(request, event);

  // A Vercel Cron nem rendelkezik munkamenettel; a végpont a CRON_SECRET-tel maga védi magát.
  if (request.nextUrl.pathname.startsWith("/api/cron/")) return NextResponse.next();

  // Átléptetés a bemutató-elosztóból: a belépőjegyet az útvonal maga ellenőrzi, és a meglévő munkamenetet lecseréli.
  if (request.nextUrl.pathname === "/sso") return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  // Adatbázishiba esetén a kérés nem kap hozzáférést.
  const session = await validateSessionToken(token).catch(() => null);
  const signedIn = session?.stage === "full";
  const path = request.nextUrl.pathname;
  if (path === RESET_PATH) return NextResponse.next();
  const isPublic = PUBLIC_PATHS.includes(path);

  if (!signedIn && !isPublic) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  // Meghívólink: más fiókjával belépve is megnyílik (közös gépen ne a másik ember felületére vigyen).
  if (signedIn && path === "/regisztracio" && request.nextUrl.searchParams.has("token")) return NextResponse.next();
  if (signedIn && isPublic) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.png|logo.png).*)"],
};
