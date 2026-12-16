"use client";

import { useEffect } from "react";

/**
 * Központi tevékenységnapló – böngészős követő. Minden alrendszerben AZONOS fájl
 * (forrás: pannonguardlogok/kit). Rögzíti az oldalmegnyitásokat, kattintásokat, űrlapküldéseket,
 * a fül láthatóságát és az aktív időt, és néhány másodpercenként elküldi a `/api/naplo` végpontnak.
 *
 * Amit SOHA nem rögzít: begépelt szöveg, jelszó, mezők értéke, a vágólap tartalma.
 */

type Queued = { t: string; ts: number; n: number; p: string; ti?: string; d?: Record<string, unknown> };

const ENDPOINT = "/api/naplo";
const FLUSH_MS = 2500;
const BEAT_MS = 15_000;
const IDLE_MS = 60_000;

const cut = (value: string | null | undefined, max = 80) => {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : undefined;
};

/** A titkos paramétereket (meghívó-token) már a böngészőben kitakarja. */
const currentPath = () =>
  (location.pathname + location.search).replace(/([?&](?:token|code|jegy|ticket|t|key|secret)=)[^&#]*/gi, "$1…").slice(0, 300);

function labelFor(element: Element): string | undefined {
  const id = element.getAttribute("id");
  const byFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  return cut(
    element.getAttribute("aria-label") ??
      byFor?.textContent ??
      element.closest("label")?.textContent ??
      element.getAttribute("placeholder") ??
      element.getAttribute("title") ??
      element.getAttribute("name"),
  );
}

/** A kattintott elemből az a legközelebbi ős, amelyik „valami”: gomb, link, mező, sor. */
function describe(start: Element) {
  const actionable =
    start.closest("a,button,summary,label,select,input,textarea,[role='button'],[role='tab'],[role='menuitem'],[role='option'],[role='link'],[role='checkbox'],[role='switch'],[onclick],[data-naplo]") ??
    start;
  const tag = actionable.tagName.toLowerCase();
  const input = actionable as HTMLInputElement;
  // Szerkeszthető terület (pl. szövegszerkesztő) tartalma ugyanúgy nem kerülhet a naplóba, mint a mezőké.
  const editable = (actionable as HTMLElement).isContentEditable || Boolean(actionable.querySelector("[contenteditable='true'],textarea,input:not([type='checkbox']):not([type='radio']):not([type='submit']):not([type='button'])"));
  const field = tag === "input" || tag === "textarea" || tag === "select" || editable;
  const href = actionable instanceof HTMLAnchorElement ? actionable.getAttribute("href") : null;
  const region = actionable.closest("nav,header,aside,footer,dialog,[role='dialog'],form,table,main");
  const heading = actionable.closest("section,article,dialog,[role='dialog'],form")?.querySelector("h1,h2,h3,legend");
  return {
    tag,
    // Mező esetén a felirata, soha nem a tartalma.
    text: field ? labelFor(actionable) : cut(actionable.getAttribute("data-naplo") ?? actionable.getAttribute("aria-label") ?? (actionable as HTMLElement).innerText ?? actionable.textContent) ?? cut(actionable.getAttribute("title")),
    ...(field && { field: cut(input.name || input.id, 60), kind: input.type }),
    ...(actionable.getAttribute("role") && { role: actionable.getAttribute("role") }),
    ...(actionable.id && { id: cut(actionable.id, 60) }),
    ...(href && { href: href.replace(/([?&](?:token|code|jegy|ticket|t|key|secret)=)[^&#]*/gi, "$1…").slice(0, 200) }),
    ...(actionable instanceof HTMLAnchorElement && actionable.hasAttribute("download") && { download: true }),
    ...(actionable instanceof HTMLAnchorElement && actionable.target === "_blank" && { newTab: true }),
    ...(actionable instanceof HTMLButtonElement && actionable.type === "submit" && { submit: true }),
    ...((actionable as HTMLButtonElement).disabled && { disabled: true }),
    ...(region && { area: region.getAttribute("aria-label")?.slice(0, 60) ?? region.tagName.toLowerCase() }),
    ...(heading && heading !== actionable && { section: cut((heading as HTMLElement).innerText ?? heading.textContent, 60) }),
    ...(actionable !== start && start.tagName && { inner: start.tagName.toLowerCase() }),
  };
}

export function NaploTracker() {
  useEffect(() => {
    const state = window as typeof window & { __pgNaplo?: boolean };
    if (state.__pgNaplo) return;
    state.__pgNaplo = true;

    let tab = "";
    let newTab = false;
    try {
      tab = sessionStorage.getItem("pg_naplo_tab") ?? "";
      if (!tab) {
        tab = Array.from(crypto.getRandomValues(new Uint8Array(9)), (byte) => byte.toString(36).padStart(2, "0")).join("").slice(0, 16);
        sessionStorage.setItem("pg_naplo_tab", tab);
        newTab = true;
      }
    } catch {
      tab = Math.random().toString(36).slice(2, 14);
      newTab = true;
    }

    const queue: Queued[] = [];
    let seq = 0;
    let path = currentPath();
    let pageSince = Date.now();
    let pageActive = 0;
    let scrollMax = 0;
    let lastInput = Date.now();
    let idle = false;
    let idleSince = 0;
    const beat = { activeMs: 0, keys: 0, moves: 0, scrolls: 0 };
    let tick = Date.now();
    let lastBeat = Date.now();
    let pointer = "mouse";
    let lastMove = { x: 0, y: 0, has: false };
    const recent: { key: string; at: number }[] = [];

    const push = (t: string, d?: Record<string, unknown>) => {
      if (queue.length > 300) queue.shift();
      queue.push({ t, ts: Date.now(), n: ++seq, p: path, ti: cut(document.title, 160), ...(d && { d }) });
    };

    const send = (final = false) => {
      const hasBeat = beat.activeMs > 0 || beat.keys > 0 || beat.moves > 0 || beat.scrolls > 0;
      const due = Date.now() - lastBeat >= BEAT_MS && document.visibilityState === "visible";
      if (!queue.length && !due && !(final && hasBeat)) return;
      const body = JSON.stringify({
        tab,
        sent: Date.now(),
        screen: `${screen.width}x${screen.height}`,
        viewport: `${innerWidth}x${innerHeight}`,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        beat: { ...beat },
        events: queue.splice(0, 100),
      });
      beat.activeMs = beat.keys = beat.moves = beat.scrolls = 0;
      lastBeat = Date.now();
      try {
        if (final && navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: "application/json" }))) return;
        void fetch(ENDPOINT, { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: body.length < 60_000, credentials: "same-origin" }).catch(() => undefined);
      } catch {
        // A naplózás hibája a felhasználót nem érintheti.
      }
    };

    /** Aktív idő: csak az számít, amikor a fül látszik, és az elmúlt percben volt bevitel. */
    const account = () => {
      const now = Date.now();
      const elapsed = Math.min(now - tick, 5000);
      tick = now;
      if (document.visibilityState === "visible" && now - lastInput < IDLE_MS) {
        beat.activeMs += elapsed;
        pageActive += elapsed;
      }
      if (!idle && document.visibilityState === "visible" && now - lastInput >= IDLE_MS) {
        idle = true;
        idleSince = lastInput;
        push("idle.start");
      }
    };

    const touch = () => {
      const now = Date.now();
      if (idle) {
        idle = false;
        push("idle.end", { idleMs: now - idleSince });
      }
      lastInput = now;
    };

    const view = (how: string) => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      push("page.view", {
        how,
        ...(how === "load" && nav && { loadMs: Math.round(nav.domContentLoadedEventEnd), navType: nav.type }),
        ...(document.referrer && { ref: document.referrer.slice(0, 200) }),
        ...(location.hash && { hash: location.hash.slice(0, 60) }),
      });
    };

    const leave = () => {
      push("page.leave", { dwellMs: Date.now() - pageSince, activeMs: pageActive, scroll: scrollMax });
    };

    const routeChanged = () => {
      const next = currentPath();
      if (next === path) return;
      account();
      leave();
      path = next;
      pageSince = Date.now();
      pageActive = 0;
      scrollMax = 0;
      // A cím a navigáció után frissül; megvárjuk, hogy a naplóban a helyes oldalcím szerepeljen.
      setTimeout(() => view("route"), 350);
    };

    const history = window.history;
    const original = { push: history.pushState, replace: history.replaceState };
    history.pushState = function (...args) {
      const result = original.push.apply(this, args);
      setTimeout(routeChanged, 0);
      return result;
    };
    history.replaceState = function (...args) {
      const result = original.replace.apply(this, args);
      setTimeout(routeChanged, 0);
      return result;
    };

    // Új böngészőfül (vagy új ablak) megnyitásakor egyszer az eszköz jellemzői is bekerülnek a naplóba.
    if (newTab) {
      const nav = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string } };
      push("tab.open", {
        screen: `${screen.width}x${screen.height}`,
        viewport: `${innerWidth}x${innerHeight}`,
        dpr: devicePixelRatio,
        depth: screen.colorDepth,
        lang: navigator.language,
        langs: (navigator.languages ?? []).slice(0, 5).join(","),
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        platform: navigator.platform,
        cores: navigator.hardwareConcurrency,
        ...(nav.deviceMemory && { memGb: nav.deviceMemory }),
        touch: navigator.maxTouchPoints,
        ...(nav.connection?.effectiveType && { net: nav.connection.effectiveType }),
        dark: matchMedia("(prefers-color-scheme: dark)").matches,
        online: navigator.onLine,
      });
    }
    view("load");

    const onPointerDown = (event: PointerEvent) => {
      pointer = event.pointerType || "mouse";
      touch();
    };

    const onClick = (event: MouseEvent) => {
      touch();
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const info = describe(target);
      // A billentyűzetről (Enter, szóköz) indított kattintásnak nincs egérpozíciója.
      const keyboard = event.detail === 0;
      const how = keyboard ? "keyboard" : ((event as PointerEvent).pointerType || pointer);
      const d: Record<string, unknown> = {
        ...info,
        how,
        ...(!keyboard && { x: Math.round(event.clientX), y: Math.round(event.clientY), px: Math.round((event.clientX / innerWidth) * 100), py: Math.round((event.clientY / innerHeight) * 100) }),
        ...(event.button !== 0 && { button: event.button }),
        ...((event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) && {
          mods: [event.ctrlKey && "Ctrl", event.metaKey && "Cmd", event.shiftKey && "Shift", event.altKey && "Alt"].filter(Boolean).join("+"),
        }),
        ...(event.detail > 1 && { nth: event.detail }),
      };
      push("click", d);

      // Dühkattintás: ugyanarra az elemre legalább négyszer két másodpercen belül.
      const key = `${info.tag}|${info.text ?? ""}|${info.id ?? ""}`;
      const now = Date.now();
      recent.push({ key, at: now });
      while (recent.length && now - recent[0].at > 2000) recent.shift();
      if (recent.filter((item) => item.key === key).length === 4) push("click.rage", { ...info, count: 4 });
    };

    const onDouble = (event: MouseEvent) => {
      if (event.target instanceof Element) push("click.double", describe(event.target));
    };

    const onContext = (event: MouseEvent) => {
      touch();
      if (event.target instanceof Element) push("click.context", { ...describe(event.target), x: Math.round(event.clientX), y: Math.round(event.clientY) });
    };

    const onKey = (event: KeyboardEvent) => {
      touch();
      beat.keys += 1;
      // Csak a parancsbillentyűk kerülnek a naplóba – a begépelt karakterek soha.
      const named = ["Escape", "F5", "F11", "F12", "PrintScreen"].includes(event.key);
      const combo = (event.ctrlKey || event.metaKey || event.altKey) && event.key.length === 1;
      if (!combo && !named) return;
      if (event.repeat) return;
      const keys = [event.ctrlKey && "Ctrl", event.metaKey && "Cmd", event.altKey && "Alt", event.shiftKey && "Shift", event.key.length === 1 ? event.key.toUpperCase() : event.key]
        .filter(Boolean)
        .join("+");
      push("key.shortcut", { keys });
    };

    const onChange = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return;
      const base = { field: cut(target.name || target.id, 60), label: labelFor(target), kind: target.type };
      if (target instanceof HTMLInputElement && target.type === "file") {
        const files = [...(target.files ?? [])];
        push("field.file", { ...base, count: files.length, files: files.slice(0, 10).map((file) => `${file.name.slice(0, 80)} (${Math.round(file.size / 1024)} kB)`) });
        return;
      }
      const secret = target.type === "password" || /pass|jelsz|code|kod|totp|otp|token|secret/i.test(`${target.name} ${target.id} ${target.autocomplete}`);
      push("field.change", {
        ...base,
        // Jelölőnégyzetnél és listánál a választás látszik; szöveges mezőnél csak a hossz, a tartalom soha.
        ...(target instanceof HTMLInputElement && (target.type === "checkbox" || target.type === "radio") && { checked: target.checked }),
        ...(target instanceof HTMLSelectElement && { choice: cut(target.selectedOptions[0]?.textContent, 80) }),
        ...(!secret && !(target instanceof HTMLSelectElement) && target.type !== "checkbox" && target.type !== "radio" && { length: target.value.length }),
        ...(secret && { secret: true }),
      });
    };

    const onSubmit = (event: SubmitEvent) => {
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form) return;
      const fields = [...form.elements]
        .map((element) => (element as HTMLInputElement).name)
        .filter((name) => name && !name.startsWith("$ACTION"));
      const heading = form.closest("section,article,dialog,[role='dialog'],main")?.querySelector("h1,h2,h3,legend");
      push("form.submit", {
        form: cut(form.getAttribute("aria-label") ?? form.getAttribute("name") ?? form.id, 60),
        fields: [...new Set(fields)].slice(0, 20).join(", ").slice(0, 300),
        count: form.elements.length,
        ...(event.submitter && { button: cut((event.submitter as HTMLElement).innerText ?? event.submitter.getAttribute("aria-label")) }),
        ...(heading && { section: cut((heading as HTMLElement).innerText ?? heading.textContent, 60) }),
      });
    };

    const clip = (type: string) => () => {
      const selection = type === "clip.paste" ? "" : String(getSelection() ?? "");
      const active = document.activeElement;
      push(type, {
        ...(type !== "clip.paste" && { length: selection.length }),
        ...(active instanceof HTMLElement && active !== document.body && { where: labelFor(active) ?? active.tagName.toLowerCase() }),
      });
    };

    const onVisibility = () => {
      account();
      if (document.visibilityState === "hidden") {
        push("tab.hidden");
        send(true);
      } else {
        tick = Date.now();
        push("tab.visible");
      }
    };

    const onScroll = () => {
      beat.scrolls += 1;
      lastInput = Date.now();
      const doc = document.documentElement;
      const total = doc.scrollHeight - innerHeight;
      if (total > 0) scrollMax = Math.max(scrollMax, Math.min(100, Math.round((scrollY / total) * 100)));
    };

    const onMove = (event: PointerEvent) => {
      if (lastMove.has) beat.moves += Math.round(Math.hypot(event.clientX - lastMove.x, event.clientY - lastMove.y));
      lastMove = { x: event.clientX, y: event.clientY, has: true };
      if (idle) touch();
      else lastInput = Date.now();
    };

    const onError = (event: ErrorEvent) => {
      push("error.js", { message: cut(event.message, 200), source: cut(event.filename?.split("/").pop(), 80), line: event.lineno });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      push("error.js", { message: cut(String((event.reason as Error)?.message ?? event.reason), 200), promise: true });
    };
    const onHide = () => {
      account();
      leave();
      send(true);
    };
    const onBlur = () => push("window.blur");
    const onFocus = () => push("window.focus");
    const onPrint = () => push("print");
    const onOffline = () => push("net.offline");
    const onOnline = () => push("net.online");
    const onDrop = (event: DragEvent) => {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length) push("drag.drop", { count: files.length, files: files.slice(0, 10).map((file) => `${file.name.slice(0, 80)} (${Math.round(file.size / 1024)} kB)`) });
    };
    const copy = clip("clip.copy");
    const cutText = clip("clip.cut");
    const paste = clip("clip.paste");

    const options = { capture: true, passive: true } as const;
    document.addEventListener("pointerdown", onPointerDown, options);
    document.addEventListener("click", onClick, options);
    document.addEventListener("dblclick", onDouble, options);
    document.addEventListener("contextmenu", onContext, options);
    document.addEventListener("keydown", onKey, options);
    document.addEventListener("change", onChange, options);
    document.addEventListener("submit", onSubmit, options);
    document.addEventListener("copy", copy, options);
    document.addEventListener("cut", cutText, options);
    document.addEventListener("paste", paste, options);
    document.addEventListener("drop", onDrop, options);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("scroll", onScroll, options);
    document.addEventListener("pointermove", onMove, options);
    window.addEventListener("popstate", routeChanged);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("beforeprint", onPrint);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    const timer = window.setInterval(() => {
      account();
      send();
    }, FLUSH_MS);

    return () => {
      window.clearInterval(timer);
      history.pushState = original.push;
      history.replaceState = original.replace;
      document.removeEventListener("pointerdown", onPointerDown, options);
      document.removeEventListener("click", onClick, options);
      document.removeEventListener("dblclick", onDouble, options);
      document.removeEventListener("contextmenu", onContext, options);
      document.removeEventListener("keydown", onKey, options);
      document.removeEventListener("change", onChange, options);
      document.removeEventListener("submit", onSubmit, options);
      document.removeEventListener("copy", copy, options);
      document.removeEventListener("cut", cutText, options);
      document.removeEventListener("paste", paste, options);
      document.removeEventListener("drop", onDrop, options);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("scroll", onScroll, options);
      document.removeEventListener("pointermove", onMove, options);
      window.removeEventListener("popstate", routeChanged);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("beforeprint", onPrint);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      state.__pgNaplo = false;
    };
  }, []);

  return null;
}
