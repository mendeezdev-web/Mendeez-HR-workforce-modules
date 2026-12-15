// Who is calling a Creative Studio API route. Server-only.
import { SESSION_COOKIE } from "@/lib/constants";
import { cookies, headers } from "next/headers";
import { canOpen } from "@/lib/access";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { readSession } from "@/lib/services/auth";

/** The signed-in person's email when they may open Creative, otherwise null. */
export async function studioUser(): Promise<string | null> {
  const jar = await cookies();
  const email = readSession(jar.get(SESSION_COOKIE)?.value);
  if (!email) return null;
  await refreshAccess();
  if (!isSignInAllowed(email) || !canOpen(email, "creative")) return null;
  return email;
}

/**
 * The signed-in person's email when they may LOOK at studio pictures and clips: people with Creative, and people with
 * the CEO room (its Creative tab shows the work). Looking only: making and changing things needs studioUser().
 */
export async function studioViewer(): Promise<string | null> {
  const jar = await cookies();
  const email = readSession(jar.get(SESSION_COOKIE)?.value);
  if (!email) return null;
  await refreshAccess();
  if (!isSignInAllowed(email) || !(canOpen(email, "creative") || canOpen(email, "ceo"))) return null;
  return email;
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
