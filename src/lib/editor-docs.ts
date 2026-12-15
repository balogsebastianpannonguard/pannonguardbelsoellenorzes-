import "server-only";
import type { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { ownCollection } from "@/lib/owner";

/** A PannonGuard szerkesztő dokumentumai (AI-elemzések, összefoglalók, átszerkesztett iratok). */
export type EditorDoc = {
  _id: ObjectId;
  title: string;
  /** Szűrt HTML (lib/rich-text). */
  html: string;
  /** Miből készült (ha dokumentumból). */
  source?: { type: SourceType; id: string; name: string };
  /** Milyen AI-feladat eredménye (pl. „Elemzés”). */
  task?: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
};

export type SourceType = "library" | "audit";

export const editorDocs = async () => ownCollection((await getDb()).collection<EditorDoc>("editor_documents"));

/**
 * Verziótörténet: a dokumentum korábbi állapotai. Új verzió készül, mielőtt egy mentés felülírná a tartalmat –
 * szerkesztés közben legfeljebb néhány percenként, nagyobb törlés előtt és visszaállítás előtt pedig mindig –,
 * így egy véletlen törlés után is vissza lehet térni egy korábbi állapotra.
 */
export type EditorVersion = {
  _id: ObjectId;
  docId: ObjectId;
  title: string;
  html: string;
  /** Mikor volt ez az állapot érvényes (a dokumentum akkori mentési ideje). */
  savedAt: Date;
  /** Miért készült: időközi mentés, nagyobb törlés előtti állapot, kézi mentés vagy visszaállítás előtti állapot. */
  reason: "auto" | "shrink" | "manual" | "restore";
};

export const editorVersions = async () => ownCollection((await getDb()).collection<EditorVersion>("editor_versions"));

/** Dokumentumonként ennyi verziót őrzünk meg (a legrégebbiek törlődnek). */
export const MAX_EDITOR_VERSIONS = 60;
/** Folyamatos szerkesztés közben ennyi időnként készül új verzió. */
export const VERSION_INTERVAL_MS = 4 * 60_000;

/** A HTML-ből kinyert sima szöveg (hossz-összevetéshez és előnézethez). */
export const plainText = (html: string) =>
  html
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

let versionIndex: Promise<unknown> | undefined;
function ensureVersionIndex() {
  versionIndex ??= getDb()
    .then((db) => db.collection("editor_versions").createIndex({ ownerId: 1, docId: 1, savedAt: -1 }))
    .catch(() => {
      versionIndex = undefined;
    });
  return versionIndex;
}

/**
 * A dokumentum jelenlegi (felülírás előtti) állapotának eltárolása verzióként, ha indokolt:
 * - `force`: mindig (kézi mentés, visszaállítás előtt);
 * - nagyobb törlésnél (az új szöveg jóval rövidebb a réginél) mindig;
 * - egyébként csak ha a legutóbbi verzió óta eltelt a megadott idő.
 * Azonos tartalmú verzió nem készül kétszer egymás után.
 */
export async function snapshotBeforeChange(current: Pick<EditorDoc, "_id" | "title" | "html" | "updatedAt">, next: { title: string; html: string }, force?: EditorVersion["reason"]) {
  if (current.title === next.title && current.html === next.html && !force) return false;
  await ensureVersionIndex();
  const collection = await editorVersions();
  const last = await collection.find({ docId: current._id }).sort({ savedAt: -1 }).limit(1).next();
  if (last && last.html === current.html && last.title === current.title) return false;

  const before = plainText(current.html).length;
  const after = plainText(next.html).length;
  const shrink = before >= 80 && after < before * 0.6;
  const due = !last || Date.now() - last.savedAt.getTime() >= VERSION_INTERVAL_MS;
  if (!force && !shrink && !due) return false;
  // Üres dokumentumról nem érdemes verziót őrizni (kivéve visszaállítás előtt, hogy az is visszavonható legyen).
  if (!before && force !== "restore") return false;

  await collection.insertOne({ docId: current._id, title: current.title, html: current.html, savedAt: new Date(), reason: force ?? (shrink ? "shrink" : "auto") } as EditorVersion);
  const stale = await collection.find({ docId: current._id }, { projection: { _id: 1 } }).sort({ savedAt: -1 }).skip(MAX_EDITOR_VERSIONS).toArray();
  if (stale.length) await collection.deleteMany({ _id: { $in: stale.map((item) => item._id) } });
  return true;
}
