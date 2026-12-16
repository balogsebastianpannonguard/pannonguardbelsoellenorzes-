import "server-only";
import { createPublicKey, randomBytes, verify, type KeyObject } from "node:crypto";
import { ObjectId } from "mongodb";
import { APP_ROLE, getAccessState } from "@/lib/invitations";
import { getDb, getInvitesDb } from "@/lib/mongodb";
import { hashPassword } from "@/lib/password";
import { seal } from "@/lib/secret-box";
import { SSO_APP, SSO_EMAIL, SSO_INVITER, SSO_NAME } from "@/lib/sso-account";
import { generateTotpSecret } from "@/lib/totp";
import { users } from "@/lib/users";

/**
 * Átléptetés a bemutató-elosztóból (pannonguardkomplexxbemutatodemoteszt).
 *
 * Az elosztó rövid életű, Ed25519-cel aláírt belépőjegyet állít ki; itt csak a nyilvános kulcs van meg
 * (BEMUTATO_SSO_PUBLIC_KEY), tehát ez az alrendszer jegyet ellenőrizni tud, kiállítani nem. Egy jegy csak
 * a megnevezett alrendszerben (`aud`), egy percig és egyetlenegyszer váltható be. A belépés a közös
 * bemutató-fiókba történik, amelynek a meghívója az Elosztóban látszik: ott visszavonva vagy törölve
 * az átléptetés ebben az alrendszerben azonnal megszűnik. A változó törlése az egészet kikapcsolja.
 */

let cachedKey: { source: string; key: KeyObject } | undefined;

function publicKey() {
  const source = process.env.BEMUTATO_SSO_PUBLIC_KEY;
  if (!source) return null;
  if (cachedKey?.source !== source) {
    cachedKey = { source, key: createPublicKey({ key: Buffer.from(source, "base64"), format: "der", type: "spki" }) };
  }
  return cachedKey.key;
}

type Ticket = { jti: string; exp: number };

/** Az aláírás, a címzett és a lejárat ellenőrzése. Adatbázist nem érint. */
export function verifyTicket(ticket: string): Ticket | null {
  try {
    const key = publicKey();
    if (!key || ticket.length > 600) return null;
    const [version, payload, signature, ...rest] = ticket.split(".");
    if (version !== "v1" || !payload || !signature || rest.length) return null;
    if (!verify(null, Buffer.from(`v1.${payload}`), key, Buffer.from(signature, "base64url"))) return null;

    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    const now = Math.floor(Date.now() / 1000);
    const { aud, iat, exp, jti } = data;
    if (aud !== SSO_APP) return null;
    if (typeof iat !== "number" || typeof exp !== "number" || typeof jti !== "string") return null;
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(jti)) return null;
    // Lejárt, a jövőből érkezett vagy túl hosszú életű jegyet nem fogadunk el.
    if (exp <= now || iat > now + 30 || exp - iat > 120) return null;
    return { jti, exp };
  } catch {
    return null;
  }
}

let ticketIndex: Promise<unknown> | undefined;

/** Egyszer használható: a jegy azonosítóját eltesszük, a második beváltás elbukik. */
export async function consumeTicket({ jti, exp }: Ticket) {
  const collection = (await getDb()).collection<{ _id: string; expiresAt: Date }>("sso_tickets");
  ticketIndex ??= collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => undefined);
  await ticketIndex;
  try {
    await collection.insertOne({ _id: jti, expiresAt: new Date((exp + 300) * 1000) });
    return true;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return false;
    throw error;
  }
}

type SsoInvitation = {
  _id: ObjectId;
  email: string;
  role: string;
  invitedBy: string;
  firstInvitedAt: Date;
  invitedAt: Date;
  emailStatus: "sent";
  sendCount: number;
  registeredAt: Date;
  name: string;
  totpEnabledAt?: Date;
  revokedAt?: Date;
};

/** A bemutató-fiók meghívója az Elosztóban; az első átlépéskor jön létre. Visszavont meghívónál `null`. */
async function ensureInvitation(now: Date) {
  const collection = (await getInvitesDb()).collection<SsoInvitation>("invitations");
  const filter = { email: SSO_EMAIL, role: APP_ROLE };
  const create = () =>
    collection.findOneAndUpdate(
      filter,
      {
        $setOnInsert: {
          invitedBy: SSO_INVITER,
          firstInvitedAt: now,
          invitedAt: now,
          emailStatus: "sent",
          sendCount: 0,
          registeredAt: now,
          name: SSO_NAME,
          totpEnabledAt: now,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
  // Két egyidejű első átlépésnél az egyik beszúrás ütközik; ilyenkor a másik dokumentumát olvassuk ki.
  const doc = await create().catch(() => collection.findOne(filter));
  return doc && !doc.revokedAt ? doc : null;
}

/**
 * A bemutató-fiók ebben az alrendszerben. A jelszava véletlen és sehol nincs meg, a hitelesítő kulcsa
 * sincs kiadva: a fiókba kizárólag a bemutató-elosztó belépőjegyével lehet bejutni.
 * `null`, ha az Elosztóban a hozzáférést visszavonták vagy a meghívót törölték.
 */
export async function ensureSsoUser() {
  const now = new Date();
  const collection = await users();
  const existing = await collection.findOne({ email: SSO_EMAIL });
  if (existing) {
    if ((await getAccessState(existing.invitationId)).revoked) return null;
    // A hitelesítő visszaállítása az Elosztóban ezt a fiókot nem zárja ki (nincs kiadott kulcsa).
    await collection.updateOne({ _id: existing._id }, { $set: { totpEnabledAt: now, lastLoginAt: now } });
    return { userId: existing._id, invitationId: existing.invitationId };
  }

  const invitation = await ensureInvitation(now);
  if (!invitation) return null;
  try {
    const inserted = await collection.insertOne({
      _id: new ObjectId(),
      email: SSO_EMAIL,
      name: SSO_NAME,
      passwordHash: await hashPassword(randomBytes(48).toString("base64url")),
      totpSecret: seal(generateTotpSecret()),
      totpEnabledAt: now,
      invitationId: invitation._id,
      invitedBy: SSO_INVITER,
      createdAt: now,
      lastLoginAt: now,
    });
    return { userId: inserted.insertedId, invitationId: invitation._id };
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const raced = await collection.findOne({ email: SSO_EMAIL });
    return raced ? { userId: raced._id, invitationId: raced.invitationId } : null;
  }
}
