"use client";

import { useEffect } from "react";

/**
 * A belépőoldalon törli Pajzs böngészőben tárolt beszélgetését: kijelentkezés után a következő felhasználó
 * (közös gépen) ne láthassa az előző kérdéseit és válaszait.
 */
export function ClearAssistantHistory() {
  useEffect(() => {
    try {
      sessionStorage.removeItem("pg-belso-pajzs-v1");
      sessionStorage.removeItem("pg-belso-pajzs-bubble");
    } catch {}
  }, []);
  return null;
}
