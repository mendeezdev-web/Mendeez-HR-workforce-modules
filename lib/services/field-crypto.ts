// Application-level encryption for a few personal fields kept in the database (staff bank account numbers). AES-256-GCM
// with a key that lives in the server settings (FIELD_ENCRYPTION_KEY, 32 bytes as 64 hex characters or base64), not in
// the database, so a copy of the database alone shows nothing. A sealed value looks like "enc1:<iv>:<tag>:<data>".
//
// Without a key nothing is sealed and plain values pass through, so the app keeps working until the key is set. A
// sealed value cannot be opened without the key: openField then returns null and the caller shows nothing.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const PREFIX = "enc1:";

function keyOf(raw: string | undefined): Buffer | null {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const key = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64");
  return key.length === 32 ? key : null;
}

export const fieldKeyConfigured = (raw = process.env.FIELD_ENCRYPTION_KEY) => keyOf(raw) !== null;
export const isSealed = (value: string) => value.startsWith(PREFIX);

/** Seals a value. With no key, or an empty value, the value comes back unchanged. */
export function sealField(plain: string, raw = process.env.FIELD_ENCRYPTION_KEY): string {
  const key = keyOf(raw);
  if (!key || !plain || isSealed(plain)) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `${PREFIX}${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${data.toString("base64url")}`;
}

/** Opens a sealed value, or returns a plain value as it is. Null when it is sealed and cannot be opened (no key, wrong key, damaged). */
export function openField(value: string, raw = process.env.FIELD_ENCRYPTION_KEY): string | null {
  if (!isSealed(value)) return value;
  const key = keyOf(raw);
  const [iv, tag, data] = value.slice(PREFIX.length).split(":");
  if (!key || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
