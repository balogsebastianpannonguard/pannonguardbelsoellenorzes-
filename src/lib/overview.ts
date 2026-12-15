import "server-only";
import type { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { addDays, dayKey } from "@/lib/dates";
import type { AuditEvent } from "@/lib/audit";

type Entry = { event: AuditEvent; at: Date };

export type LoginDay = { day: string; success: number; failure: number };

/** A saját fiók utolsó 14 napjának belépései a naplóból. */
export async function loadActivity(userId: ObjectId, now: Date) {
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const entries = await (await getDb())
    .collection<Entry>("audit_log")
    .find({ userId, at: { $gte: since } }, { projection: { _id: 0, event: 1, at: 1 } })
    .sort({ at: -1 })
    .toArray();

  const today = dayKey(now);
  const days: LoginDay[] = Array.from({ length: 14 }, (_, index) => ({
    day: addDays(today, index - 13),
    success: 0,
    failure: 0,
  }));
  const byDay = new Map(days.map((entry) => [entry.day, entry]));

  let failures = 0;
  const logins: Date[] = [];
  for (const { event, at } of entries) {
    const bucket = byDay.get(dayKey(at));
    if (event === "login.success") {
      logins.push(at);
      if (bucket) bucket.success += 1;
    }
    if (event === "login.failure" || event === "totp.failure" || event === "login.locked") {
      failures += 1;
      if (bucket) bucket.failure += 1;
    }
  }

  return {
    days,
    failures,
    logins30: logins.length,
    // A legfrissebb belépés a mostani, ezért az előző a második.
    previousLogin: logins[1] as Date | undefined,
  };
}

export type RecentFile = { id: string; name: string; kind: string; size: number; uploadedAt: Date; ocr: boolean };

/** A Dokumentumok és a Szerkesztő számai, a legutóbb feltöltött iratokkal az Áttekintéshez. */
export async function loadLibraryPulse(limit = 5): Promise<{ library: number; editor: number; recent: RecentFile[] }> {
  try {
    const [{ library }, { editorDocs }] = await Promise.all([import("@/lib/library"), import("@/lib/editor-docs")]);
    const [docs, edited] = await Promise.all([library(), editorDocs()]);
    const [total, editor, recent] = await Promise.all([
      docs.estimatedDocumentCount(),
      edited.estimatedDocumentCount(),
      docs.find({}, { projection: { name: 1, kind: 1, size: 1, uploadedAt: 1, ocr: 1 } }).sort({ uploadedAt: -1 }).limit(limit).toArray(),
    ]);
    return {
      library: total,
      editor,
      recent: recent.map((doc) => ({ id: String(doc._id), name: doc.name, kind: doc.kind, size: doc.size, uploadedAt: doc.uploadedAt, ocr: Boolean(doc.ocr) })),
    };
  } catch (error) {
    console.error("Áttekintés – dokumentumok:", (error as Error).name);
    return { library: 0, editor: 0, recent: [] };
  }
}
