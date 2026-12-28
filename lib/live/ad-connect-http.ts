// Shared bits of the ad-account connect routes (app/api/oauth/[channel]/start and /callback). Server-only.
import { randomBytes } from "node:crypto";
import { canOpen, readOnly, shopLock } from "@/lib/access";
import { sessionEmail } from "@/lib/session";
import { openShort, signShort } from "@/lib/services/auth";

const STATE_MS = 15 * 60_000;

/** The site's own address, as the browser sees it (the platform must send people back to the same host). */
export function originOf(req: Request): string {
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host") || new URL(req.url).host;
  const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
  return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
}

/** The signed-in person who may connect ad accounts (the Marketing screen, not a shop login), or null. */
export async function connector(): Promise<string | null> {
  const email = await sessionEmail({ write: true });
  if (!email || !canOpen(email, "marketing") || shopLock(email) || readOnly(email)) return null;
  return email;
}

export const newState = (email: string, channel: string) => signShort(email, `oauth-${channel}`, randomBytes(9).toString("base64url"), STATE_MS);
export const stateOk = (state: string | null, email: string, channel: string) => openShort(state, email, `oauth-${channel}`) != null;

export function back(req: Request, flag: string) {
  return Response.redirect(`${originOf(req)}/marketing?view=connect&${flag}`, 303);
}
