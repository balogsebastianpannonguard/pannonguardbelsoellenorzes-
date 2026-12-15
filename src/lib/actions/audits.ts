"use server";

import { createHash } from "node:crypto";
import { recordActivity } from "@/lib/activity";
import { ObjectId } from "mongodb";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { Binary } from "mongodb";
import { AiError, aiAvailable, aiTranscribe } from "@/lib/ai";
import {
  analyzeTable,
  analyzeText,
  auditFileBlobs,
  auditFiles,
  audits,
  contentTypeOf,
  isImageFile,
  MAX_STORED_TEXT,
  needsOcr,
  sortIssues,
  tableText,
  type AuditFileDoc,
} from "@/lib/audits";
import { extractDocumentText, isPdfFile, isTableFile, isTextFile, MAX_FILE_BYTES, parseTable } from "@/lib/files";
import { DAY, longText, text, type FormState } from "@/lib/form";
import { requireUser } from "@/lib/session";

export async function createAudit(_previous: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const name = text(formData, "name", 140);
  const area = text(formData, "area", 120);
  const periodFrom = text(formData, "periodFrom", 10);
  const periodTo = text(formData, "periodTo", 10);
  const lead = text(formData, "lead", 100);
  const notes = longText(formData, "notes", 4000);

  if (name.length < 3) return { error: "Adj nevet az ellenőrzésnek (legalább 3 karakter)." };
  if (periodFrom && !DAY.test(periodFrom)) return { error: "Érvénytelen kezdő dátum." };
  if (periodTo && !DAY.test(periodTo)) return { error: "Érvénytelen záró dátum." };
  if (periodFrom && periodTo && periodFrom > periodTo) return { error: "A záró dátum nem lehet a kezdő előtt." };

  const id = new ObjectId();
  await (await audits()).insertOne({
    _id: id,
    name,
    ...(area && { area }),
    ...(periodFrom && { periodFrom }),
    ...(periodTo && { periodTo }),
    ...(lead && { lead }),
    ...(notes && { notes }),
    createdAt: new Date(),
    createdBy: user.name,
  });
  await recordActivity("audit.create", { target: { type: "ellenőrzés", id: String(id), name } });
  refresh();
  redirect(`/ellenori-adatok/${id}`);
}

export async function deleteAudit(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!ObjectId.isValid(id)) return;
  const auditId = new ObjectId(id);
  const fileIds = (await (await auditFiles()).find({ auditId }, { projection: { _id: 1 } }).toArray()).map((file) => file._id);
  if (fileIds.length) await (await auditFileBlobs()).deleteMany({ _id: { $in: fileIds } });
  await (await auditFiles()).deleteMany({ auditId });
  const audit = await (await audits()).findOneAndDelete({ _id: auditId });
  if (audit) await recordActivity("audit.delete", { target: { type: "ellenőrzés", id, name: audit.name }, detail: { fájlok: fileIds.length } });
  refresh();
  redirect("/ellenori-adatok");
}

export async function uploadAuditFiles(_previous: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const auditId = String(formData.get("auditId") ?? "");
  if (!ObjectId.isValid(auditId)) return { error: "Ismeretlen ellenőrzés." };
  if (!(await (await audits()).findOne({ _id: new ObjectId(auditId) }, { projection: { _id: 1 } }))) {
    return { error: "Az ellenőrzés nem található." };
  }

  const picked = formData.getAll("files").filter((item): item is File => item instanceof File && Boolean(item.name));
  const files = picked.filter((file) => file.size > 0);
  const emptyFiles = picked.filter((file) => file.size === 0).map((file) => `${file.name.slice(0, 160)}: üres fájl (0 bájt)`);
  if (files.length === 0) return { error: emptyFiles.length ? emptyFiles.join(" · ") : "Válaszd ki a feltöltendő fájlokat." };
  if (files.length > 8) return { error: "Egy kérésben legfeljebb 8 fájl tölthető fel." };
  if (files.some((file) => file.size > MAX_FILE_BYTES) || files.reduce((sum, file) => sum + file.size, 0) > MAX_FILE_BYTES) {
    return { error: "Egy fájl (egy kérés) legfeljebb 4 MB lehet." };
  }

  const collection = await auditFiles();
  const problems: string[] = [...emptyFiles];
  let saved = 0;

  for (const file of files) {
    const name = file.name.slice(0, 160);
    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      const sha256 = createHash("sha256").update(buffer).digest("hex");
      if (await collection.findOne({ auditId: new ObjectId(auditId), sha256 }, { projection: { _id: 1 } })) {
        problems.push(`${name}: ez a fájl már szerepel ennél az ellenőrzésnél`);
        continue;
      }
      let doc: Omit<AuditFileDoc, "_id">;
      const contentType = contentTypeOf(name);
      const base = { auditId: new ObjectId(auditId), name, size: file.size, sha256, uploadedAt: new Date(), uploadedBy: user.name, stored: true, contentType };

      // Táblázatként csak az Excel és a CSV kerül be; a PDF irat (szkennelt is) a szöveges ágon, szövegfelismeréssel.
      if (isTableFile(name) && !isPdfFile(name)) {
        try {
          const table = await parseTable(buffer, name);
          const issues = analyzeTable(table.headers, table.rows, table.truncated);
          if ((table.sheets ?? 1) > 1) issues.push({ level: "info", message: `A munkafüzet ${table.sheets} munkalapjából csak az elsőt vizsgáltuk.` });
          doc = { ...base, kind: "table", text: tableText(table.headers, table.rows), issues: sortIssues(issues) };
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (!message.startsWith("A táblázatban")) throw error;
          // A hiányos táblázat is bekerül a nyilvántartásba, a hibával együtt.
          doc = { ...base, kind: "table", text: "", issues: [{ level: "error", message }] };
        }
      } else if (isTextFile(name) || isImageFile(name)) {
        const extracted = isImageFile(name) ? { text: "", pages: undefined } : await extractDocumentText(buffer, name);
        const scanned = (name.toLowerCase().endsWith(".pdf") || isImageFile(name)) && needsOcr(extracted.text, extracted.pages);
        const ocrText = scanned ? await recognize(buffer, contentType, name) : undefined;
        const finalText = ocrText?.text || extracted.text;
        doc = {
          ...base,
          kind: "text",
          text: finalText.slice(0, MAX_STORED_TEXT),
          ocr: Boolean(ocrText?.text),
          issues: sortIssues([...analyzeText(finalText, name, extracted.pages, Boolean(ocrText?.text)), ...(ocrText?.issue ? [ocrText.issue] : [])]),
        };
      } else {
        problems.push(`${name}: nem támogatott fájltípus (feltölthető: Excel .xlsx, CSV, PDF, Word .docx, TXT, kép)`);
        continue;
      }
      const _id = new ObjectId();
      // Előbb az eredeti fájl, hogy a nyilvántartásban ne legyen „árva” tétel.
      await (await auditFileBlobs()).insertOne({ _id, data: new Binary(buffer), contentType });
      await collection.insertOne({ _id, ...doc });
      await recordActivity("auditfile.upload", { target: { type: "ellenőri fájl", id: String(_id), name }, detail: { méret: file.size } });
      saved += 1;
    } catch (error) {
      console.error("Ellenőri fájl feldolgozási hiba:", (error as Error).name);
      problems.push(`${name}: ${/password/i.test((error as Error).name + (error as Error).message) ? "jelszóval védett, ezért nem olvasható; a védelem feloldása után tölthető fel" : "nem dolgozható fel (sérült fájl, vagy a kiterjesztése nem a valódi típusa)"}`);
    }
  }

  refresh();
  if (saved === 0) return { error: problems.join(" · ") };
  return {
    ok: true,
    message: files.length === 1 && !problems.length ? "feltöltve és ellenőrizve" : `${saved} fájl feltöltve és ellenőrizve.${problems.length ? ` Nem sikerült: ${problems.join(" · ")}` : ""}`,
  };
}

export async function deleteAuditFile(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!ObjectId.isValid(id)) return;
  const removed = await (await auditFiles()).findOneAndDelete({ _id: new ObjectId(id) });
  if (removed) {
    await (await auditFileBlobs()).deleteOne({ _id: new ObjectId(id) });
    await recordActivity("auditfile.delete", { target: { type: "ellenőri fájl", id, name: removed.name } });
  }
  refresh();
}

/** Szkennelt PDF vagy kép szövegének felismerése; a hibát tájékoztató tételként adja vissza, nem dob. */
async function recognize(buffer: Buffer, contentType: string, name: string) {
  if (!aiAvailable()) {
    return { text: "", issue: { level: "warning" as const, message: "A szövegfelismeréshez (OCR) AI-kulcs kell (ANTHROPIC_API_KEY); beállítás után a fájl oldalán újrafuttatható." } };
  }
  try {
    return { text: await aiTranscribe({ data: buffer, mimeType: contentType, fileName: name }) };
  } catch (error) {
    const reason = error instanceof AiError ? error.message : "ismeretlen hiba";
    return { text: "", issue: { level: "warning" as const, message: `A szövegfelismerés most nem sikerült (${reason}); a fájl oldalán újrafuttatható.` } };
  }
}

/** Szövegfelismerés (OCR) utólagos futtatása egy már feltöltött, szkennelt fájlon. */
export async function recognizeAuditFile(id: string): Promise<FormState> {
  await requireUser();
  if (!ObjectId.isValid(id)) return { error: "Ismeretlen fájl." };
  if (!aiAvailable()) return { error: "A szövegfelismeréshez AI-kulcs kell (ANTHROPIC_API_KEY)." };
  const _id = new ObjectId(id);
  const [file, blob] = await Promise.all([(await auditFiles()).findOne({ _id }, { projection: { name: 1 } }), (await auditFileBlobs()).findOne({ _id })]);
  if (!file) return { error: "A fájl nem található." };
  if (!blob) return { error: "Az eredeti fájl nincs meg (a tárolás bevezetése előtt töltötték fel). Töltsd fel újra." };
  const result = await recognize(Buffer.from(blob.data.buffer), blob.contentType, file.name);
  if (!result.text) return { error: result.issue?.message ?? "A fájlban nem található szöveg." };
  await (await auditFiles()).updateOne(
    { _id },
    { $set: { text: result.text.slice(0, MAX_STORED_TEXT), ocr: true, issues: sortIssues(analyzeText(result.text, file.name, undefined, true)) } },
  );
  refresh();
  return { ok: true, message: "A szöveg felismerve, az ellenőrzés frissítve." };
}
