"use client";

import Link from "next/link";
import { CircleAlert, RotateCcw } from "lucide-react";

/** A belépés előtti oldalak (belépés, regisztráció, hitelesítő beállítása) közös hibaoldala. */
export default function AuthError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="pg-panel w-full max-w-md rounded-3xl p-8 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-amber-300/12 text-amber-300">
          <CircleAlert size={26} aria-hidden />
        </span>
        <h1 className="mt-5 font-display text-2xl font-semibold">Valami elakadt</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/60">
          Az oldalt most nem sikerült betölteni. Ez többnyire átmeneti kapcsolati hiba: próbáld újra, vagy kezdd elölről a belépést.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => retry()} className="pg-button inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold">
            <RotateCcw size={16} aria-hidden /> Újra
          </button>
          <Link href="/login" className="inline-flex h-11 items-center rounded-xl border border-white/12 bg-white/5 px-5 text-sm font-medium text-white/80 transition hover:bg-white/10">
            Belépés
          </Link>
        </div>
      </div>
    </main>
  );
}
