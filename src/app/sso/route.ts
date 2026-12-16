import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { markLogin } from "@/lib/invitations";
import { createSession } from "@/lib/session";
import { consumeTicket, ensureSsoUser, verifyTicket } from "@/lib/sso";
import { SSO_EMAIL, ssoEnabled } from "@/lib/sso-account";

const refuse = (message: string, status: number) =>
  new NextResponse(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });

/** Átléptetés a bemutató-elosztóból: érvényes belépőjegyre teljes munkamenetet ad a közös bemutató-fiókba. */
export async function GET(request: Request) {
  if (!ssoEnabled()) return refuse("Az oldal nem található.", 404);

  const ticket = verifyTicket(new URL(request.url).searchParams.get("ticket") ?? "");
  if (!ticket) {
    return refuse("A belépőjegy érvénytelen vagy lejárt. Nyissa meg újra az alrendszert a bemutató-elosztóból.", 403);
  }

  try {
    if (!(await consumeTicket(ticket))) {
      return refuse("Ezt a belépőjegyet már felhasználták. Nyissa meg újra az alrendszert a bemutató-elosztóból.", 403);
    }
    const account = await ensureSsoUser();
    if (!account) {
      return refuse("A bemutató-fiók hozzáférését ebben az alrendszerben visszavonták.", 403);
    }
    await Promise.all([
      markLogin(account.invitationId),
      recordAudit("login.sso", SSO_EMAIL, account.userId),
    ]);
    await createSession(account.userId, account.invitationId, "full");
  } catch (error) {
    console.error("Átléptetési hiba:", (error as Error).name);
    return refuse("A belépés átmenetileg nem érhető el.", 503);
  }

  const response = NextResponse.redirect(new URL("/", request.url), 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
