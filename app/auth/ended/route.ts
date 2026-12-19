import { SESSION_COOKIE } from "@/lib/constants";
import { readSessionId } from "@/lib/services/auth";
import { sessionEnded } from "@/lib/services/user-activity";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// requireUser sends a session that was ended elsewhere (Users screen, My profile) here. A page cannot clear a cookie,
// a route can: drop it and show the sign-in page with the reason.
// Only a session that really was ended is dropped: a page on another site that points a visitor here cannot sign them out.
export async function GET(request: Request) {
  const jar = await cookies();
  const sid = readSessionId(jar.get(SESSION_COOKIE)?.value);
  if (!sid || !(await sessionEnded(sid))) return NextResponse.redirect(new URL("/", request.url));
  jar.delete(SESSION_COOKIE);
  return NextResponse.redirect(new URL("/login?e=ended", request.url));
}
