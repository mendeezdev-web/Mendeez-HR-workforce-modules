// Who is calling a Creative Studio API route. Server-only.
import { headers } from "next/headers";
import { canOpen } from "@/lib/access";
import { sessionEmail } from "@/lib/session";
import { canUseUploader } from "@/lib/uploader-access";

/**
 * The signed-in person's email when they may open Creative, otherwise null. Pass { write: true } from a route that makes or
 * keeps something: a login that may only look (the ad agency) then gets null too, and so
 * does everyone while saving in Creative is closed.
 */
export async function studioUser(opts?: { write?: boolean }): Promise<string | null> {
  const email = await sessionEmail({ ...opts, module: "creative" });
  if (!email) return null;
  if (!canOpen(email, "creative")) return null;
  return email;
}

/**
 * The signed-in person's email when they may LOOK at studio pictures and clips: people with Creative, and people with
 * the CEO room (its Creative tab shows the work). Looking only: making and changing things needs studioUser({ write: true }).
 */
export async function studioViewer(): Promise<string | null> {
  const email = await sessionEmail();
  if (!email) return null;
  if (!(canOpen(email, "creative") || canOpen(email, "ceo"))) return null;
  return email;
}

/** The same for the product uploader: people who prepare products there. Pass { write: true } from a route that saves. */
export async function uploaderUser(opts?: { write?: boolean }): Promise<string | null> {
  const email = await sessionEmail({ ...opts, module: "ecom-ops" });
  return email && canUseUploader(email) ? email : null;
}

/** False when a POST comes from another site, so another site cannot spend AI pictures with someone's cookie. */
export async function sameSite(request: Request): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return true;
  const ours = [new URL(request.url).host, h.get("x-forwarded-host"), h.get("host")].filter(Boolean);
  try {
    return ours.includes(new URL(origin).host);
  } catch {
    return false;
  }
}
