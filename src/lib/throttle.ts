import "server-only";
import { headers } from "next/headers";
import { getDb } from "@/lib/mongodb";

const MAX_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;

const throttle = async () =>
  (await getDb()).collection<{ _id: string; count: number; expiresAt: Date }>("login_throttle");

/** Visszaadja, hogy a mostani próbálkozás még belefér-e a keretbe (15 perces ablak). */
export async function registerAttempt(key: string, max = MAX_ATTEMPTS) {
  const collection = await throttle();
  const now = new Date();
  // A lejárt számlálót a háttértörlés (TTL) akár egy perc késéssel viszi el; addig se számítson.
  await collection.deleteOne({ _id: key, expiresAt: { $lte: now } });
  const result = await collection.findOneAndUpdate(
    { _id: key },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(now.getTime() + WINDOW_MS) } },
    { upsert: true, returnDocument: "after" },
  );
  return (result?.count ?? 0) <= max;
}

/** Igaz, ha a kulcs kerete már betelt (új próbálkozás számolása nélkül). */
export async function isLocked(key: string, max = MAX_ATTEMPTS) {
  const doc = await (await throttle()).findOne({ _id: key, expiresAt: { $gt: new Date() } });
  return (doc?.count ?? 0) >= max;
}

/** Törli a kulcsot és a hozzá tartozó, címenkénti („kulcs|IP”) számlálókat. */
export async function clearAttempts(key: string) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await (await throttle()).deleteMany({ _id: { $regex: `^${escaped}(\\||$)` } });
}

/** A kérés IP-címe a számlálók kulcsához. */
export async function clientIp() {
  return (await headers()).get("x-forwarded-for")?.split(",")[0].trim().slice(0, 64) || "ismeretlen";
}
