import type { ReactNode } from "react";

export function PageTitle({
  eyebrow,
  title,
  accent,
  children,
}: {
  eyebrow: string;
  title: string;
  accent?: string;
  children?: ReactNode;
}) {
  return (
    <div className="pg-rise relative border-b border-white/8 pb-6 after:absolute after:-bottom-px after:left-0 after:h-px after:w-24 after:bg-linear-to-r after:from-mint after:to-transparent print:border-0 print:pb-0 print:after:hidden">
      <p className="text-[0.7rem] font-semibold tracking-[0.22em] text-mint uppercase">{eyebrow}</p>
      <h1 className="mt-2 font-display text-3xl leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">
        {title} {accent && <span className="pg-accent-text">{accent}</span>}
      </h1>
      {children && <div className="mt-3 max-w-2xl leading-relaxed text-white/60">{children}</div>}
    </div>
  );
}
