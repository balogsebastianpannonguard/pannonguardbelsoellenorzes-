"use client";

import { useEffect, useRef, useState } from "react";

/** Hatjegyű kód beviteli mező; hat számjegynél magától elküldi az űrlapot. Hibás kód után kiürül, és visszakapja a fókuszt. */
export function CodeInput({ disabled }: { disabled?: boolean }) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const wasDisabled = useRef(false);

  useEffect(() => {
    // A küldés alatt a mező le van tiltva (elveszti a fókuszt); ha visszajön, a kód hibás volt: újra lehet írni.
    if (wasDisabled.current && !disabled) {
      setValue("");
      ref.current?.focus();
    }
    wasDisabled.current = Boolean(disabled);
  }, [disabled]);

  return (
    <div className="relative">
      <input
        ref={ref}
        name="code"
        value={value}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "").slice(0, 6);
          setValue(digits);
          if (digits.length === 6) event.target.form?.requestSubmit();
        }}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        required
        pattern="\d{6}"
        maxLength={6}
        readOnly={disabled}
        aria-busy={disabled}
        aria-label="Hatjegyű kód"
        className={`pg-field pg-input h-16 w-full rounded-2xl text-center font-display text-3xl font-semibold tracking-[0.6em] text-white caret-mint placeholder:text-white/15 ${disabled ? "opacity-60" : ""}`}
        placeholder="••••••"
      />
    </div>
  );
}
