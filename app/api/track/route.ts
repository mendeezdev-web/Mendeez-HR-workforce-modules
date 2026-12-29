import { SESSION_COOKIE } from "@/lib/constants";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { readSession, readSessionId } from "@/lib/services/auth";
import { frontDoorOpen } from "@/lib/services/cf-access";
import { clientIp } from "@/lib/services/login-log";
import { cleanPath, firstSend, isSessionEnded, recordEvent } from "@/lib/services/user-activity";

export const dynamic = "force-dynamic";

// POST /api/track   body: {"path": "/retail/ops?tab=x", "leave": false}
// Sent by components/page-track.tsx (navigator.sendBeacon) when a signed-in person opens a page, switches a tab, or
// hides the browser tab. It feeds the Journey on Users > person and on My profile. Always answers 204: the browser
// does not wait for it and there is nothing to show.
export async function POST(request: Request) {
  const done = new NextResponse(null, { status: 204 });
  // Same site only: another site cannot write steps into someone's journey with their cookie.
  const h = await headers();
  const origin = h.get("origin");
  if (origin) {
    const ours = [new URL(request.url).host, h.get("x-forwarded-host"), h.get("host")].filter(Boolean);
    let theirs = "";
    try {
      theirs = new URL(origin).host;
    } catch {
      return done;
    }
    if (!ours.includes(theirs)) return done;
  }

  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const email = readSession(token);
  if (!email || !(await frontDoorOpen(headers))) return done;
  const sid = readSessionId(token);
  if (sid && isSessionEnded(sid)) return done;
  await refreshAccess();
  if (!isSignInAllowed(email)) return done;

  let body: { path?: unknown; leave?: unknown };
  try {
    body = (await request.json()) as { path?: unknown; leave?: unknown };
  } catch {
    return done;
  }
  const path = cleanPath(String(body.path ?? ""));
  if (!path) return done;
  const kind = body.leave === true ? "leave" : "page";
  if (!firstSend(sid || email, kind, path)) return done;

  await recordEvent({ email, kind, sid, path, ip: await clientIp(h), userAgent: h.get("user-agent") });
  return done;
}
