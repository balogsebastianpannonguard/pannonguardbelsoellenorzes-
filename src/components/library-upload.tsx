"use client";

import { UploadQueue } from "@/components/upload-queue";
import { uploadLibraryFiles } from "@/lib/actions/library";

export function LibraryUpload({ accept }: { accept: string }) {
  return (
    <UploadQueue
      action={uploadLibraryFiles}
      accept={accept}
      linkBase="/dokumentumok"
      title="Húzd ide a dokumentumokat, vagy kattints a tallózáshoz"
      hint="PDF (szkennelt is), Word (.docx, .doc), TXT, fénykép. Egyszerre akár 20 fájl; egy fájl legfeljebb 4 MB. A szkennelt iratok szövegét az AI olvassa ki."
    />
  );
}
