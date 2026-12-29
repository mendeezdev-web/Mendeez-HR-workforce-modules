// Seals a secret (an ad platform's access or refresh token) before it is stored in the database, and opens it again.
// AES-256-GCM, so a copy of the database alone does not give the token away. Server-only.
//
// Two keys. "v2" is sealed with TOKEN_SEAL_KEY, a key of its own, so the session secret can be changed without
// disconnecting the channels. "v1" is the older form, sealed with a key made from AUTH_SECRET: it still opens, and is
// sealed again with the new key the next time it is used or its document is saved (resealed). Without TOKEN_SEAL_KEY
// everything stays v1, as before. Once v2 tokens exist, TOKEN_SEAL_KEY must stay as it is: they open with nothing else.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { assertAuthSecret, getConfig } from "@/lib/config";

const digest = (text: string) => createHash("sha256").update(text).digest();
const sessionKey = () => digest("secret-box." + assertAuthSecret(getConfig().authSecret));
const ownKey = () => {
  const raw = getConfig().tokenSealKey;
  return raw ? digest("token-seal." + raw) : null;
};

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const own = ownKey();
  const c = createCipheriv("aes-256-gcm", own ?? sessionKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [own ? "v2" : "v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** The sealed text, or null when it cannot be opened (its key was changed or removed, or it is damaged). */
export function openSealed(sealed: string | null | undefined): string | null {
  const parts = String(sealed || "").split(".");
  if (parts.length !== 4 || (parts[0] !== "v1" && parts[0] !== "v2")) return null;
  try {
    const key = parts[0] === "v2" ? ownKey() : sessionKey();
    if (!key) return null;
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
    d.setAuthTag(Buffer.from(parts[2], "base64url"));
    return Buffer.concat([d.update(Buffer.from(parts[3], "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** True for a token still sealed with the session secret although TOKEN_SEAL_KEY is set. */
export const onOldKey = (sealed: string) => sealed.startsWith("v1.") && ownKey() !== null;

/** The same secret sealed with the new key when it is still on the old one; otherwise, or if it does not open, unchanged. */
export function resealed(sealed: string): string {
  const plain = onOldKey(sealed) ? openSealed(sealed) : null;
  return plain === null ? sealed : seal(plain);
}
