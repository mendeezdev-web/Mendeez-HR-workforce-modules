// The Android app and shift location with the app closed. The website cannot read a phone's location once it is
// closed; the Android app can. A person turns that on for their own phone on My workspace: the website makes a key for
// that phone and hands it to the app through a link only the app opens (lib/workforce/phone-links.ts). From then on the
// app asks the server every 15 minutes "is this person's shift running?", and only when the answer is yes does it read
// the location and send it (app/api/workforce/ping).
import { createHash } from "node:crypto";

/** What is kept of a phone's key: its SHA-256, so the key itself is nowhere on the server. */
export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The key in an "Authorization: Bearer ..." header, or "" when the header is not one or the key is not the right shape. */
export function bearerOf(header: string | null | undefined): string {
  const m = /^Bearer\s+([A-Za-z0-9_-]{32,128})$/.exec(String(header || "").trim());
  return m ? m[1] : "";
}
