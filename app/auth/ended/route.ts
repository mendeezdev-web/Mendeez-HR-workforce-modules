import { SESSION_COOKIE } from "@/lib/constants";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// requireUser sends a session that was ended elsewhere (Users screen, My profile) here. A page cannot clear a cookie,
// a route can: drop it and show the sign-in page with the reason.
export async function GET(request: Request) {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  return NextResponse.redirect(new URL("/login?e=ended", request.url));
}
