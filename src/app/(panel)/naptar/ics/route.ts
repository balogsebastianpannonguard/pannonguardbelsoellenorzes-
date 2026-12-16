import { createHash } from "node:crypto";
import { addDays, dayKey } from "@/lib/dates";
import { requireUser } from "@/lib/session";
import { EVENT_KINDS, loadCalendar } from "@/lib/smart";

const escape = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** A 75 oktetnél hosszabb sorokat a szabvány (RFC 5545) szerint tördelni kell. */
function fold(line: string) {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 74) return line;
  const parts: string[] = [];
  let current = "";
  for (const char of line) {
    if (Buffer.byteLength(current + char, "utf8") > 73) {
      parts.push(current);
      current = char;
    } else current += char;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** A belépett felhasználó nyitott határidői naptárfájlként (egész napos események, emlékeztetővel). */
export async function GET() {
  await requireUser();
  const now = new Date();
  const today = dayKey(now);
  const from = addDays(today, -60);
  const events = (await loadCalendar(now)).filter((event) => !event.done && event.date >= from);
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PannonGuard//Belso ellenorzes//HU", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:PannonGuard – belső ellenőrzési határidők"];
  for (const event of events) {
    const day = event.date.replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${createHash("sha256").update(event.id).digest("hex").slice(0, 32)}@pannonguard-belsoellenorzes`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day}`,
      `DTEND;VALUE=DATE:${addDays(event.date, 1).replace(/-/g, "")}`,
      `SUMMARY:${escape(`${EVENT_KINDS[event.kind].label}: ${event.title}`)}`,
      ...(event.detail ? [`DESCRIPTION:${escape(event.detail)}`] : []),
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escape(event.title)}`,
      "TRIGGER:-P1D",
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="pannonguard-hataridok-${today}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
