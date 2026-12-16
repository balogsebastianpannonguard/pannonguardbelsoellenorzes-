import "server-only";
import { createHash } from "node:crypto";
import type { Db, ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { NAPLO_APP } from "@/lib/naplo-app";

/**
 * Központi tevékenységnapló (Logok modul) – közös csomag, minden alrendszerben AZONOS fájl.
 * A forráspéldány a `pannonguardlogok/kit` mappában van; módosítás után onnan kell szétmásolni.
 *
 * Minden esemény a közös `pannonguard_logok` adatbázisba kerül. A naplózás soha nem akaszthat meg
 * semmit: minden hiba elnyelődik, és az írás a válasz elküldése után is futhat.
 * Begépelt szöveg, jelszó és mezőérték SOHA nem kerül a naplóba – csak az, hogy mi történt.
 */

/** Éles naplóba csak éles (production) futás ír; fejlesztés és tesztadatbázis a teszt-naplóba megy. */
export function logsDbName() {
  if (process.env.LOGS_DB) return process.env.LOGS_DB;
  const own = process.env.MONGODB_DB ?? "";
  const test = process.env.NODE_ENV !== "production" || /te?szt/i.test(own);
  return test ? "pannonguard_logok_teszt" : "pannonguard_logok";
}

async function logsDb(): Promise<Db> {
  return (await getDb()).client.db(logsDbName());
}

/* ---------- Ki csinálta ---------- */

export type NaploActor = {
  /** user: meghívott munkatárs · admin: felhasználónevű rendszergazda · shared: közös bemutató-fiók · anon: nincs belépve */
  kind: "user" | "admin" | "shared" | "anon";
  id?: string;
  email?: string;
  name: string;
  /** Köztes munkamenet (pl. a hatjegyű kódra vár). */
  stage?: string;
};

export type NaploIdentity = { sid?: string; actor: NaploActor };

type CookieJar = { getAll(): { name: string; value: string }[] };

const ANON: NaploActor = { kind: "anon", name: "Nincs belépve" };
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

const cache = globalThis as typeof globalThis & {
  pgNaploIdentity?: Map<string, { until: number; identity: NaploIdentity }>;
  pgNaploRate?: Map<string, { minute: number; count: number }>;
};

/**
 * A munkamenet-sütiből kideríti, ki van belépve. Mindhárom fióktípust kezeli (munkatárs, rendszergazda,
 * közös bemutató-fiók), ezért nem kell alrendszerenként külön megírni. A sütit nem a kliens mondja meg,
 * hanem a szerver olvassa: a naplóban szereplő név nem hamisítható a böngészőből.
 */
export async function naploIdentify(jar: CookieJar): Promise<NaploIdentity> {
  try {
    const cookie = jar.getAll().find(({ name }) => /^(__Host-)?pg_[a-z_]*session$/.test(name));
    if (!cookie?.value) return { actor: ANON };
    const sessionId = sha(cookie.value);
    const store = (cache.pgNaploIdentity ??= new Map());
    const hit = store.get(sessionId);
    if (hit && hit.until > Date.now()) return hit.identity;

    const db = await getDb();
    const session = await db
      .collection<{ _id: string; userId?: ObjectId; username?: string; stage?: string; expiresAt?: Date }>("sessions")
      .findOne({ _id: sessionId });
    let identity: NaploIdentity = { actor: ANON };
    if (session && (!session.expiresAt || session.expiresAt.getTime() > Date.now())) {
      const sid = sha(`naplo:${NAPLO_APP}:${sessionId}`).slice(0, 24);
      const stage = session.stage && session.stage !== "full" ? session.stage : undefined;
      if (session.userId) {
        const user = await db
          .collection<{ _id: ObjectId; email?: string; name?: string }>("users")
          .findOne({ _id: session.userId }, { projection: { email: 1, name: 1 } });
        identity = {
          sid,
          actor: {
            kind: "user",
            id: String(session.userId),
            email: user?.email,
            name: user?.name ?? user?.email ?? "Ismeretlen fiók",
            ...(stage && { stage }),
          },
        };
      } else if (session.username) {
        identity = { sid, actor: { kind: "admin", name: session.username } };
      } else {
        identity = { sid, actor: { kind: "shared", name: "Közös bemutató-fiók" } };
      }
    }
    if (store.size > 2000) store.clear();
    store.set(sessionId, { until: Date.now() + (identity.sid ? 60_000 : 5_000), identity });
    return identity;
  } catch {
    return { actor: ANON };
  }
}

/* ---------- Honnan, milyen eszközről ---------- */

export type NaploDevice = { kind: "desktop" | "mobile" | "tablet" | "bot"; os: string; browser: string };

export function parseUserAgent(ua: string): NaploDevice {
  const pick = (pattern: RegExp) => ua.match(pattern)?.[1]?.replace(/_/g, ".") ?? "";
  let os = "Ismeretlen rendszer";
  if (/iPhone|iPod/.test(ua)) os = `iOS ${pick(/OS (\d+[_.\d]*)/)}`;
  else if (/iPad/.test(ua)) os = `iPadOS ${pick(/OS (\d+[_.\d]*)/)}`;
  else if (/Android/.test(ua)) os = `Android ${pick(/Android (\d+[.\d]*)/)}`;
  else if (/Windows NT/.test(ua)) os = `Windows ${{ "10.0": "10/11", "6.3": "8.1", "6.1": "7" }[pick(/Windows NT (\d+\.\d+)/)] ?? pick(/Windows NT (\d+\.\d+)/)}`;
  else if (/Mac OS X/.test(ua)) os = `macOS ${pick(/Mac OS X (\d+[_.\d]*)/)}`;
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Linux/.test(ua)) os = "Linux";

  let browser = "Ismeretlen böngésző";
  if (/Edg(?:e|A|iOS)?\//.test(ua)) browser = `Edge ${pick(/Edg(?:e|A|iOS)?\/(\d+)/)}`;
  else if (/OPR\//.test(ua)) browser = `Opera ${pick(/OPR\/(\d+)/)}`;
  else if (/SamsungBrowser\//.test(ua)) browser = `Samsung Internet ${pick(/SamsungBrowser\/(\d+)/)}`;
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = `Firefox ${pick(/(?:Firefox|FxiOS)\/(\d+)/)}`;
  else if (/Chrome\/|CriOS\//.test(ua)) browser = `Chrome ${pick(/(?:Chrome|CriOS)\/(\d+)/)}`;
  else if (/Safari\//.test(ua)) browser = `Safari ${pick(/Version\/(\d+[.\d]*)/)}`;
  else if (/curl|wget|python|node|Go-http|bot|spider|crawl/i.test(ua)) browser = ua.split(/[\s/]/)[0].slice(0, 30) || browser;

  const kind = /bot|spider|crawl|curl|wget|python-requests|Go-http|HeadlessChrome/i.test(ua)
    ? "bot"
    : /iPad|Tablet|Android(?!.*Mobile)/.test(ua)
      ? "tablet"
      : /Mobi|iPhone|iPod|Android/.test(ua)
        ? "mobile"
        : "desktop";
  return { kind, os: os.trim(), browser: browser.trim() };
}

export type NaploGeo = {
  country?: string;
  region?: string;
  city?: string;
  lat?: number;
  lon?: number;
  tz?: string;
  postal?: string;
  asn?: string;
};

type HeaderBag = { get(name: string): string | null };

function decode(value: string | null) {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value).slice(0, 80);
  } catch {
    return value.slice(0, 80);
  }
}

/** A kérésből kiolvasható minden: IP-cím, hely (a Vercel peremhálózata adja), eszköz, nyelv. */
export function naploRequestMeta(headers: HeaderBag) {
  const ua = (headers.get("user-agent") ?? "").slice(0, 300);
  const forwarded = headers.get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean) ?? [];
  const ip = (forwarded[0] ?? headers.get("x-real-ip") ?? "ismeretlen").slice(0, 64);
  const number = (value: string | null) => (value && Number.isFinite(Number(value)) ? Number(value) : undefined);
  const geo: NaploGeo = {
    country: decode(headers.get("x-vercel-ip-country")),
    region: decode(headers.get("x-vercel-ip-country-region")),
    city: decode(headers.get("x-vercel-ip-city")),
    lat: number(headers.get("x-vercel-ip-latitude")),
    lon: number(headers.get("x-vercel-ip-longitude")),
    tz: decode(headers.get("x-vercel-ip-timezone")),
    postal: decode(headers.get("x-vercel-ip-postal-code")),
    asn: decode(headers.get("x-vercel-ip-as-number")),
  };
  for (const key of Object.keys(geo) as (keyof NaploGeo)[]) if (geo[key] === undefined) delete geo[key];
  return {
    ip,
    ...(forwarded.length > 1 && { ipChain: forwarded.slice(0, 5).join(", ").slice(0, 200) }),
    ua,
    dev: parseUserAgent(ua),
    ...(Object.keys(geo).length > 0 && { geo }),
    lang: (headers.get("accept-language") ?? "").split(",")[0].slice(0, 20) || undefined,
    host: (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").slice(0, 120) || undefined,
  };
}

/* ---------- Írás ---------- */

export type NaploEvent = {
  /** Esemény típusa, pl. `click`, `page.view`, `auth.login.success`, `srv.action`. */
  type: string;
  at?: Date;
  path?: string;
  title?: string;
  /** Típusfüggő részletek. Érték, jelszó, begépelt szöveg nem kerülhet ide. */
  d?: Record<string, unknown>;
  /** Kész, emberi mondat (a szakmai naplókból átvett eseményeknél). */
  text?: string;
  tab?: string;
  seq?: number;
};

const BUDAPEST_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" });

type Meta = ReturnType<typeof naploRequestMeta>;
type Extra = { tab?: string; screen?: string; viewport?: string; tz?: string; activeMs?: number; keys?: number; moves?: number; scrolls?: number };

/**
 * Események mentése és a számlálók léptetése. `src`: a böngészőből (client) vagy a szerverről (server) jött-e.
 * Üres eseménylista is érvényes: a szívverés csak a jelenlétet és az aktív időt frissíti.
 */
export async function naploWrite(
  src: "client" | "server",
  identity: NaploIdentity,
  meta: Meta,
  events: NaploEvent[],
  extra: Extra = {},
) {
  try {
    const db = await logsDb();
    const now = new Date();
    const { actor, sid } = identity;
    const tab = extra.tab ?? events.find((event) => event.tab)?.tab;
    const actorKey = actor.email ?? `${actor.kind}:${actor.name}`;
    const docs = events.map((event) => ({
      at: event.at ?? now,
      app: NAPLO_APP,
      type: event.type,
      src,
      ...(sid && { sid }),
      ak: actorKey,
      ...(event.tab && { tab: event.tab }),
      ...(event.seq !== undefined && { seq: event.seq }),
      actor,
      ip: meta.ip,
      ...(meta.geo && { geo: meta.geo }),
      dev: meta.dev,
      ua: meta.ua,
      ...(event.path && { path: event.path.slice(0, 300) }),
      ...(event.title && { title: event.title.slice(0, 160) }),
      ...(event.text && { text: event.text.slice(0, 500) }),
      ...(event.d && Object.keys(event.d).length > 0 && { d: event.d }),
    }));

    const clicks = events.filter(({ type }) => type === "click").length;
    const views = events.filter(({ type }) => type === "page.view").length;
    const last = [...events].reverse().find((event) => event.path);
    const activeMs = Math.max(0, Math.min(extra.activeMs ?? 0, 120_000));
    const counters = {
      n: events.length,
      clicks,
      views,
      activeMs,
      keys: Math.max(0, Math.min(extra.keys ?? 0, 5000)),
      moves: Math.max(0, Math.min(extra.moves ?? 0, 100_000)),
      scrolls: Math.max(0, Math.min(extra.scrolls ?? 0, 5000)),
    };
    const sessionKey = `${NAPLO_APP}:${sid ?? `anon:${tab ?? meta.ip}`}`;
    const day = BUDAPEST_DAY.format(now);
    const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    const tasks: Promise<unknown>[] = [];

    if (docs.length) tasks.push(db.collection("events").insertMany(docs, { ordered: false }));

    // Munkamenet-összesítő: jelenlét, aktív idő, eszköz, hely. A szerveroldali események nem hosszabbítják a jelenlétet.
    if (src === "client" || sid) {
      tasks.push(
        db.collection<{ _id: string }>("sessions").updateOne(
          { _id: sessionKey },
          {
            $setOnInsert: { app: NAPLO_APP, startedAt: now, firstIp: meta.ip },
            $set: {
              actor,
              actorKey,
              ...(sid && { sid }),
              ...(src === "client" && { lastAt: now }),
              lastSrvAt: now,
              ip: meta.ip,
              ua: meta.ua,
              dev: meta.dev,
              ...(meta.geo && { geo: meta.geo }),
              ...(meta.lang && { lang: meta.lang }),
              ...(meta.host && { host: meta.host }),
              ...(last?.path && { lastPath: last.path.slice(0, 300) }),
              ...(last?.title && { lastTitle: last.title.slice(0, 160) }),
              ...(extra.screen && { screen: extra.screen }),
              ...(extra.viewport && { viewport: extra.viewport }),
              ...(extra.tz && { tz: extra.tz }),
            },
            $addToSet: { ips: meta.ip, ...(tab && { tabs: tab }) },
            $inc: counters,
          },
          { upsert: true },
        ),
      );
    }

    if (docs.length || activeMs) {
      tasks.push(
        db.collection<{ _id: string }>("daily").updateOne(
          { _id: `${day}|${NAPLO_APP}|${actorKey}` },
          {
            $setOnInsert: { day, app: NAPLO_APP, actorKey, firstAt: now },
            $set: { actor, lastAt: now },
            $addToSet: { ips: meta.ip },
            $inc: counters,
          },
          { upsert: true },
        ),
      );
    }

    if (docs.length) {
      tasks.push(
        db.collection<{ _id: string }>("pulse").updateOne(
          { _id: `${NAPLO_APP}|${minute.getTime()}` },
          { $setOnInsert: { app: NAPLO_APP, t: minute }, $max: { last: now }, $inc: { n: docs.length, clicks, views } },
          { upsert: true },
        ),
      );
    }
    await Promise.all(tasks);
  } catch (error) {
    console.error("Központi napló hiba:", (error as Error).name);
  }
}

/** Szerveroldali esemény az aktuális kérés (szerverművelet, útvonalkezelő) nevében. */
export async function naploServer(event: NaploEvent, who?: Partial<NaploActor>) {
  try {
    const { cookies, headers } = await import("next/headers");
    const [jar, bag] = await Promise.all([cookies(), headers()]);
    let identity = await naploIdentify(jar);
    // A belépési eseményeknél a süti még nem (vagy már nem) azonosít: ilyenkor a hívó mondja meg, kiről van szó.
    const named = who?.email ?? who?.name;
    const same = identity.actor.kind !== "anon" && (who?.email ? who.email === identity.actor.email : who?.name === identity.actor.name || !who?.name);
    if (who && named && !same) {
      identity = {
        actor: { kind: who.kind ?? "user", name: who.name ?? named, ...(who.email && { email: who.email }), ...(who.id && { id: who.id }) },
      };
    }
    await naploWrite("server", identity, naploRequestMeta(bag), [event]);
  } catch (error) {
    console.error("Központi napló hiba:", (error as Error).name);
  }
}

/**
 * A fiókeseményeket (belépés, kilépés, hibás jelszó…) tükrözi a központi naplóba.
 * Ismeretlen fiókra irányuló sikertelen kísérletnél a begépelt azonosító csak részletként szerepel,
 * személyként nem: különben minden elgépelés külön „ember” lenne a naplóban.
 */
export function naploAudit(event: string, who: { email?: string; username?: string; userId?: unknown; detail?: string } = {}) {
  const name = who.username ?? who.email;
  const unknown = /failure|locked/.test(event) && !who.userId;
  const d = {
    ...(who.detail && { detail: who.detail.slice(0, 200) }),
    ...(unknown && name && { attempt: name.slice(0, 160) }),
  };
  return naploServer(
    { type: `auth.${event}`, ...(Object.keys(d).length > 0 && { d }) },
    name && !unknown
      ? { kind: who.username ? "admin" : "user", name: name.slice(0, 160), ...(who.email && { email: who.email.slice(0, 160) }), ...(who.userId ? { id: String(who.userId) } : {}) }
      : undefined,
  );
}

/** A modul saját szakmai naplójának bejegyzését tükrözi (ki mit módosított). */
export function naploData(action: string, text: string, d?: Record<string, unknown>, who?: { email?: string; name?: string; id?: string }) {
  return naploServer({ type: `data.${action}`, text, ...(d && { d: clean(d) as Record<string, unknown> }) }, who?.name || who?.email ? { kind: "user", ...who } : undefined);
}

/* ---------- A böngészőből érkező csomag fogadása ---------- */

const CLIENT_TYPES = new Set([
  "tab.open",
  "page.view",
  "page.leave",
  "click",
  "click.double",
  "click.rage",
  "click.context",
  "key.shortcut",
  "field.change",
  "field.file",
  "form.submit",
  "clip.copy",
  "clip.cut",
  "clip.paste",
  "tab.hidden",
  "tab.visible",
  "window.blur",
  "window.focus",
  "idle.start",
  "idle.end",
  "print",
  "net.offline",
  "net.online",
  "error.js",
  "drag.drop",
  "select.text",
  "fullscreen",
  "resize",
]);

/** Mélység-, méret- és hosszkorlátos másolat: a naplóba csak rövid, lapos adat kerülhet. */
function clean(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value * 100) / 100 : undefined;
  if (typeof value === "string") return value.slice(0, 300);
  if (depth >= 3) return undefined;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => clean(item, depth + 1)).filter((item) => item !== undefined);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as object).slice(0, 30)) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,24}$/.test(key)) continue;
      const cleaned = clean(item, depth + 1);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    return out;
  }
  return undefined;
}

/** Az útvonalból kiveszi a titkos paramétereket (meghívó- és visszaállító-token). */
function safePath(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/")) return undefined;
  return value.replace(/([?&](?:token|code|jegy|ticket|t|key|secret)=)[^&#]*/gi, "$1…").slice(0, 300);
}

const text = (value: unknown, max: number) => (typeof value === "string" && value ? value.slice(0, max) : undefined);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);

export type NaploBatchResult = { ok: boolean; status: number };

/** A `/api/naplo` végpont törzse. Csak azonos eredetű kérést fogad, szigorúan ellenőrzött alakban. */
export async function naploReceive(request: Request, jar: CookieJar): Promise<NaploBatchResult> {
  try {
    const origin = request.headers.get("origin");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (origin && host && new URL(origin).host !== host) return { ok: false, status: 403 };
    if (request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin") {
      return { ok: false, status: 403 };
    }
    const raw = await request.text();
    if (raw.length > 120_000) return { ok: false, status: 413 };
    const body = JSON.parse(raw) as Record<string, unknown>;
    const list = Array.isArray(body.events) ? body.events.slice(0, 100) : [];
    const meta = naploRequestMeta(request.headers);
    const identity = await naploIdentify(jar);

    // Belépés nélkül (a belépőoldalon) IP-címenként percenként legfeljebb 240 esemény.
    if (identity.actor.kind === "anon") {
      const rate = (cache.pgNaploRate ??= new Map());
      const minute = Math.floor(Date.now() / 60_000);
      const slot = rate.get(meta.ip);
      const used = slot?.minute === minute ? slot.count : 0;
      if (used + list.length > 240) return { ok: false, status: 429 };
      if (rate.size > 5000) rate.clear();
      rate.set(meta.ip, { minute, count: used + list.length + 1 });
    }

    const tab = text(body.tab, 24)?.replace(/[^A-Za-z0-9]/g, "");
    const now = Date.now();
    const sent = typeof body.sent === "number" ? body.sent : now;
    const events: NaploEvent[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      if (typeof entry.t !== "string" || !CLIENT_TYPES.has(entry.t)) continue;
      // A böngésző órája pontatlan lehet: az esemény korát a küldés pillanatához mérjük, legfeljebb 10 percig.
      const age = typeof entry.ts === "number" ? Math.max(0, Math.min(sent - entry.ts, 600_000)) : 0;
      events.push({
        type: entry.t,
        at: new Date(now - age),
        path: safePath(entry.p),
        title: text(entry.ti, 160),
        d: clean(entry.d) as Record<string, unknown> | undefined,
        ...(tab && { tab }),
        ...(typeof entry.n === "number" && { seq: count(entry.n) }),
      });
    }
    const beat = (body.beat ?? {}) as Record<string, unknown>;
    await naploWrite(
      "client",
      identity,
      meta,
      events,
      {
        tab,
        screen: text(body.screen, 20),
        viewport: text(body.viewport, 20),
        tz: text(body.tz, 60),
        activeMs: count(beat.activeMs),
        keys: count(beat.keys),
        moves: count(beat.moves),
        scrolls: count(beat.scrolls),
      },
    );
    return { ok: true, status: 204 };
  } catch {
    return { ok: false, status: 400 };
  }
}

/* ---------- Szerveroldali kérésnapló (proxy) ---------- */

type ProxyRequest = {
  method: string;
  headers: HeaderBag;
  cookies: CookieJar;
  nextUrl: { pathname: string; searchParams: URLSearchParams };
};

/**
 * A proxyból hívva minden módosító kérést (szerverművelet, feltöltés, API-hívás) és minden teljes oldalletöltést
 * rögzít, a válasz késleltetése nélkül. Ez akkor is naplóz, ha a böngészőben a szkript nem fut.
 */
export function naploRequest(request: ProxyRequest, event: { waitUntil(promise: Promise<unknown>): void }) {
  try {
    const path = request.nextUrl.pathname;
    if (path === "/api/naplo" || path.startsWith("/_next")) return;
    const method = request.method.toUpperCase();
    const document = method === "GET" && request.headers.get("sec-fetch-dest") === "document";
    if (!document && (method === "GET" || method === "HEAD" || method === "OPTIONS")) return;
    const action = request.headers.get("next-action");
    const type = document ? "srv.document" : action ? "srv.action" : "srv.request";
    const query = [...request.nextUrl.searchParams.keys()].slice(0, 12).join(",").slice(0, 120);
    const size = Number(request.headers.get("content-length"));
    event.waitUntil(
      (async () => {
        const identity = await naploIdentify(request.cookies);
        await naploWrite("server", identity, naploRequestMeta(request.headers), [
          {
            type,
            path,
            d: {
              method,
              ...(action && { action: action.slice(0, 12) }),
              ...(query && { query }),
              ...(Number.isFinite(size) && size > 0 && { bytes: size }),
              // A szerverműveletek űrlapjai mindig több részből álló kérések; fájlfeltöltésnek csak a többi számít.
              ...(!action && request.headers.get("content-type")?.startsWith("multipart/") && { upload: true }),
            },
          },
        ]);
      })().catch(() => undefined),
    );
  } catch {
    // A naplózás hibája nem akaszthat meg egy kérést sem.
  }
}
