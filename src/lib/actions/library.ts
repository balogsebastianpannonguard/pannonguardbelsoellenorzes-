"use server";

import { recordActivity } from "@/lib/activity";
import { createHash } from "node:crypto";
import { Binary, ObjectId } from "mongodb";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { AiError, aiAvailable, aiTranscribe } from "@/lib/ai";
import { MAX_FILE_BYTES } from "@/lib/files";
import type { FormState } from "@/lib/form";
import { MAX_LIBRARY_TEXT, extractLibraryText, library, libraryBlobs, libraryType, looksScanned, type LibraryDoc } from "@/lib/library";
import { requireUser } from "@/lib/session";

const snippetOf = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 240);

/** Szkennelt irat vagy kép szövegének felismerése AI-val; hibánál üres szöveg és magyarázat. */
async function recognize(buffer: Buffer, contentType: string, name: string) {
  if (!aiAvailable()) return { text: "", notice: "Szkennelt irat: a szövegfelismeréshez AI-kulcs kell a szerveren." };
  try {
    return { text: await aiTranscribe({ data: buffer, mimeType: contentType, fileName: name }) };
  } catch (error) {
    return { text: "", notice: `A szövegfelismerés most nem sikerült (${error instanceof AiError ? error.message : "ismeretlen hiba"}); a dokumentum oldalán újrafuttatható.` };
  }
}

export async function uploadLibraryFiles(_previous: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const picked = formData.getAll("files").filter((item): item is File => item instanceof File && Boolean(item.name));
  const files = picked.filter((file) => file.size > 0);
  const emptyFiles = picked.filter((file) => file.size === 0).map((file) => `${file.name.slice(0, 160)}: üres fájl (0 bájt)`);
  if (files.length === 0) return { error: emptyFiles.length ? emptyFiles.join(" · ") : "Válaszd ki a feltöltendő dokumentumokat." };
  if (files.length > 10) return { error: "Egy kérésben legfeljebb 10 dokumentum tölthető fel." };
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_FILE_BYTES) return { error: "Egy fájl (egy kérés) legfeljebb 4 MB lehet." };

  const problems: string[] = [...emptyFiles];
  const saved: string[] = [];
  const duplicates: string[] = [];
  for (const file of files) {
    const name = file.name.slice(0, 160);
    const type = libraryType(name);
    if (!type) {
      problems.push(`${name}: nem támogatott típus (PDF, Word, TXT vagy kép tölthető fel)`);
      continue;
    }
    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      // Ugyanaz a fájl (bájtra azonos tartalom) nem kerül be kétszer: a meglévőre mutatunk.
      const sha256 = createHash("sha256").update(buffer).digest("hex");
      const existing = await (await library()).findOne({ sha256 }, { projection: { _id: 1 } });
      if (existing) {
        duplicates.push(String(existing._id));
        continue;
      }
      const extracted = await extractLibraryText(buffer, name, type.kind);
      const scanned = (type.kind === "pdf" || type.kind === "image") && looksScanned(extracted.text, extracted.pages);
      const ocr = scanned ? await recognize(buffer, type.contentType, name) : undefined;
      const text = (ocr?.text || extracted.text).slice(0, MAX_LIBRARY_TEXT);
      const _id = new ObjectId();
      const doc: LibraryDoc = {
        _id,
        name,
        kind: type.kind,
        contentType: type.contentType,
        size: file.size,
        sha256,
        text,
        snippet: snippetOf(text),
        ...(extracted.pages && { pages: extracted.pages }),
        ...(ocr?.text && { ocr: true }),
        ...(ocr?.notice && { notice: ocr.notice }),
        uploadedAt: new Date(),
        uploadedBy: user.name,
      };
      // Előbb az eredeti, hogy a listában ne legyen „árva” tétel.
      await (await libraryBlobs()).insertOne({ _id, data: new Binary(buffer), contentType: type.contentType });
      await (await library()).insertOne(doc);
      saved.push(String(_id));
      await recordActivity("doc.upload", { target: { type: "dokumentum", id: String(_id), name }, detail: { méret: file.size, ...(ocr?.text && { szövegfelismerés: "igen" }) } });
    } catch (error) {
      console.error("Dokumentum feldolgozási hiba:", (error as Error).name);
      problems.push(`${name}: ${/password/i.test((error as Error).name + (error as Error).message) ? "jelszóval védett, ezért nem olvasható; a védelem feloldása után tölthető fel" : "nem olvasható (sérült fájl, vagy a kiterjesztése nem a valódi típusa)"}`);
    }
  }

  refresh();
  if (!saved.length && !duplicates.length) return { error: problems.join(" · ") };
  if (!saved.length && duplicates.length === 1 && !problems.length) {
    return { ok: true, id: duplicates[0], message: "már szerepel a dokumentumok között, nem töltöttük fel újra" };
  }
  const parts = [
    saved.length ? (files.length === 1 ? "feltöltve" : `${saved.length} dokumentum feltöltve`) : "",
    duplicates.length ? `${duplicates.length} már szerepelt` : "",
    problems.length ? `nem sikerült: ${problems.join(" · ")}` : "",
  ].filter(Boolean);
  return {
    ok: true,
    // A megnyitható azonosítót csak akkor adjuk vissza, ha nincs elolvasandó hibaüzenet.
    id: saved.length === 1 && !problems.length ? saved[0] : undefined,
    message: parts.join(", "),
  };
}

export async function deleteLibraryFile(id: string) {
  await requireUser();
  if (!ObjectId.isValid(id)) return;
  const _id = new ObjectId(id);
  const doc = await (await library()).findOne({ _id }, { projection: { name: 1 } });
  const result = await (await library()).deleteOne({ _id });
  if (result.deletedCount) {
    await (await libraryBlobs()).deleteOne({ _id });
    await recordActivity("doc.delete", { target: { type: "dokumentum", id, name: doc?.name } });
  }
  refresh();
  redirect("/dokumentumok");
}

/** Szövegfelismerés utólagos (újra)futtatása szkennelt PDF-en vagy képen. */
export async function recognizeLibraryFile(id: string): Promise<FormState> {
  await requireUser();
  if (!ObjectId.isValid(id)) return { error: "Ismeretlen dokumentum." };
  if (!aiAvailable()) return { error: "A szövegfelismeréshez AI-kulcs kell a szerveren." };
  const _id = new ObjectId(id);
  const [doc, blob] = await Promise.all([(await library()).findOne({ _id }, { projection: { name: 1, kind: 1 } }), (await libraryBlobs()).findOne({ _id })]);
  if (!doc || !blob) return { error: "A dokumentum nem található." };
  if (doc.kind !== "pdf" && doc.kind !== "image") return { error: "Szövegfelismerés csak PDF-en és képen futtatható." };
  const result = await recognize(Buffer.from(blob.data.buffer), blob.contentType, doc.name);
  if (!result.text) return { error: result.notice ?? "A dokumentumban nem található szöveg." };
  const text = result.text.slice(0, MAX_LIBRARY_TEXT);
  await (await library()).updateOne({ _id }, { $set: { text, snippet: snippetOf(text), ocr: true }, $unset: { notice: "" } });
  await recordActivity("doc.ocr", { target: { type: "dokumentum", id, name: doc.name } });
  refresh();
  return { ok: true, message: "A szöveg felismerve." };
}
