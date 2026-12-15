"use client";

import { UploadQueue } from "@/components/upload-queue";
import { uploadAuditFiles } from "@/lib/actions/audits";

export function AuditUpload({ auditId }: { auditId: string }) {
  return (
    <UploadQueue
      compact
      action={uploadAuditFiles}
      accept=".xlsx,.csv,.pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
      fields={{ auditId }}
      submitLabel="Feltöltés és ellenőrzés"
      busyLabel="feltöltés és ellenőrzés…"
      title="Húzd ide a fájlokat, vagy kattints a tallózáshoz"
      hint="Excel (.xlsx), CSV, PDF (szkennelt is), Word (.docx), szöveg, fénykép. Egyszerre akár 20 fájl; egy fájl legfeljebb 4 MB. Minden fájl formai ellenőrzésen megy át."
    />
  );
}
