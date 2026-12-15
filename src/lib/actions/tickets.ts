"use server";

import { headers } from "next/headers";
import { MAIL_LOGO_BASE64 } from "@/lib/mail-logo";
import { sendMail } from "@/lib/mail";
import { dayKey } from "@/lib/dates";
import { requireUser } from "@/lib/session";
import {
  TICKET_KINDS,
  TICKET_LOGO_CID,
  TICKET_PRIORITIES,
  TICKET_RECIPIENT,
  describeDevice,
  nextTicketNumber,
  takeTicketSlot,
  ticketHtml,
  ticketSubject,
  ticketText,
  tickets,
  type TicketKind,
  type TicketPriority,
} from "@/lib/tickets";

export type TicketInput = { kind: string; priority: string; title: string; description: string; page: string; diagnostics?: string[] };
export type TicketState = { ok?: boolean; number?: string; emailed?: boolean; error?: string };

/** A technikai napló sorai: legfeljebb 8 sor, soronként 300 karakter, vezérlőkarakterek nélkül. */
function cleanDiagnostics(input: unknown) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((line): line is string => typeof line === "string")
    .map((line) => line.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 300))
    .filter(Boolean)
    .slice(-8);
}

/** Hibajegyet vagy kérést vesz fel, tárolja, és HTML-levélben értesíti a fejlesztőt. */
export async function submitTicket(input: TicketInput): Promise<TicketState> {
  const user = await requireUser();
  if (typeof input !== "object" || input === null) return { error: "Hibás kérés." };

  const kind = (Object.hasOwn(TICKET_KINDS, String(input.kind)) ? input.kind : "hiba") as TicketKind;
  const priority = (Object.hasOwn(TICKET_PRIORITIES, String(input.priority)) ? input.priority : "normal") as TicketPriority;
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const description = String(input.description ?? "").replace(/\r\n/g, "\n").trim().slice(0, 4000);
  // Csak belső útvonal fogadható el, bármi más „/”.
  const page = /^\/[\w\-./\[\]]{0,150}$/.test(String(input.page ?? "")) ? String(input.page) : "/";
  const diagnostics = cleanDiagnostics(input.diagnostics);

  if (title.length < 4) return { error: "Adj a bejelentésnek rövid címet (legalább 4 karakter)." };
  if (description.length < 10) return { error: "Írd le részletesebben (legalább 10 karakter), hogy mit tapasztalsz vagy mit kérsz." };
  if (!(await takeTicketSlot(user.id))) return { error: "Az elmúlt órában már sok bejelentést küldtél. Próbáld újra később." };

  const now = new Date();
  // A sorszám éve a budapesti naptár szerinti (szilveszter éjjelén se kapjon tavalyi számot).
  const number = await nextTicketNumber(kind, Number(dayKey(now).slice(0, 4)));
  const device = describeDevice((await headers()).get("user-agent") ?? "").slice(0, 80);

  const ticket = {
    number,
    kind,
    priority,
    title,
    description,
    page,
    device,
    reporterName: user.name,
    reporterEmail: user.email,
    createdAt: now,
    ...(diagnostics.length && { diagnostics }),
  };

  const collection = await tickets();
  await collection.insertOne({ ...ticket, reporterId: user.id, emailed: false } as never);

  // A jegy innentől el van mentve: bármi történik a levélküldéssel, a felhasználó a jegyszámot kapja vissza
  // (különben újraküldené, és duplán jönne létre).
  let emailed = false;
  try {
    const failure = await sendMail({
      to: [TICKET_RECIPIENT],
      replyTo: user.email,
      subject: ticketSubject(ticket),
      text: ticketText(ticket),
      html: ticketHtml(ticket, `cid:${TICKET_LOGO_CID}`),
      attachments: [{ filename: "pannonguard.png", content: Buffer.from(MAIL_LOGO_BASE64, "base64"), contentType: "image/png", cid: TICKET_LOGO_CID }],
    });
    emailed = !failure;
    if (emailed) await collection.updateOne({ number }, { $set: { emailed: true } });
  } catch (error) {
    console.error("Jegy-értesítési hiba:", (error as Error).name);
  }

  return { ok: true, number, emailed };
}

export type MyTicket = { number: string; kind: string; title: string; createdAt: string; emailed: boolean };

/** A belépett felhasználó korábbi bejelentései (a jegyszám visszakereséséhez). */
export async function myTickets(): Promise<MyTicket[]> {
  const user = await requireUser();
  const rows = await (await tickets())
    .find({ reporterId: user.id } as never, { projection: { number: 1, kind: 1, title: 1, createdAt: 1, emailed: 1 } })
    .sort({ createdAt: -1 })
    .limit(15)
    .toArray();
  return rows.map((row) => ({ number: row.number, kind: row.kind === "keres" ? "Kérés" : "Hiba", title: row.title, createdAt: row.createdAt.toISOString(), emailed: row.emailed }));
}
