// Seals a secret (an ad platform's access or refresh token) before it is stored in the database, and opens it again.
// AES-256-GCM with a key made from AUTH_SECRET, so a copy of the database alone does not give the token away.
// Changing AUTH_SECRET makes sealed tokens unreadable: the platforms then have to be connected again. Server-only.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { assertAuthSecret, getConfig } from "@/lib/config";

const key = () => createHash("sha256").update("secret-box." + assertAuthSecret(getConfig().authSecret)).digest();

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** The sealed text, or null when it cannot be opened (changed AUTH_SECRET, or damaged). */
export function openSealed(sealed: string | null | undefined): string | null {
  const parts = String(sealed || "").split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(parts[1], "base64url"));
    d.setAuthTag(Buffer.from(parts[2], "base64url"));
    return Buffer.concat([d.update(Buffer.from(parts[3], "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
