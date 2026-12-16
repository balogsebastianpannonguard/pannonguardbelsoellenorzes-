import { dayKey } from "@/lib/dates";
import { isOpen, listFindings } from "@/lib/findings";
import { SEVERITIES, SOURCES, STATUSES } from "@/lib/findings-meta";
import { listRecommendations } from "@/lib/recommendations";
import { REC_STATUSES } from "@/lib/recommendations-meta";
import { requireUser } from "@/lib/session";

const cell = (value: unknown) => {
  const text = String(value ?? "");
  // Képletinjekció ellen: a táblázatkezelő ne értelmezze képletként.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** A megállapítások teljes nyilvántartása CSV-ben (Excelben megnyitható), a hozzájuk tartozó javaslatokkal. */
export async function GET() {
  await requireUser();
  const [rows, recs] = await Promise.all([listFindings(), listRecommendations()]);
  const today = dayKey(new Date());
  const lines = [
    ["Cím", "Súlyosság", "Állapot", "Terület", "Felelős", "Határidő", "Lejárt", "Ellenőrzés", "Forrás", "Leírás", "Bizonyíték", "Javaslatok", "Felvéve", "Felvette", "Utolsó módosítás"],
    ...rows.map((row) => [
      row.title,
      SEVERITIES[row.severity],
      STATUSES[row.status],
      row.area ?? "",
      row.owner ?? "",
      row.dueDate ?? "",
      row.dueDate && row.dueDate < today && isOpen(row.status) ? "igen" : "",
      row.auditName ?? "",
      SOURCES[row.source],
      row.description,
      row.evidence ?? "",
      recs
        .filter((rec) => rec.findingId === row.id)
        .map((rec) => `${rec.title} (${REC_STATUSES[rec.status]})`)
        .join(" | "),
      row.createdAt.slice(0, 10),
      row.createdBy,
      row.updatedAt.slice(0, 10),
    ]),
  ];
  return new Response("\uFEFF" + lines.map((line) => line.map(cell).join(";")).join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pannonguard-megallapitasok-${today}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
