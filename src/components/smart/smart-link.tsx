"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { PAJZS_OPEN_EVENT } from "@/components/smart/quick-search";

/** Belső hivatkozás; a `pajzs:<fül>` cím Pajzs megfelelő fülét nyitja meg (pl. a digitalizált iratokat). */
export function SmartLink({ href, className, children, title }: { href: string; className?: string; children: ReactNode; title?: string }) {
  if (href.startsWith("pajzs:")) {
    return (
      <button type="button" title={title} className={`text-left ${className ?? ""}`} onClick={() => window.dispatchEvent(new CustomEvent(PAJZS_OPEN_EVENT, { detail: { tab: href.slice(6) } }))}>
        {children}
      </button>
    );
  }
  return (
    <Link href={href} title={title} className={className}>
      {children}
    </Link>
  );
}
