import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { deviceEmail, pingFor } from "@/lib/live/workforce";
import { frontDoorOpen } from "@/lib/services/cf-access";
import { isViewOnlyLogin } from "@/lib/session";
import { bearerOf } from "@/lib/workforce/phone";

export const dynamic = "force-dynamic";

// POST /api/workforce/ping   header: Authorization: Bearer <the phone's key>   body: {} or {"lat":..,"lng":..,"acc":..}
//
// Called by the Android app (android/app/.../ShiftLocationWorker.java) every 15 minutes while it is closed. With an
// empty body it is a question: is this person's shift running now? Only when the answer is {"track": true} does the app
// read the location and send it here. The rule is the open page's (pingFor): the company's switch, the person's
// agreement, their shift. 401 means the key is not known any more (the person turned it off, or took their agreement
// back): the app forgets the key and stops. Nothing about the person is returned.
export async function POST(request: Request) {
  const email = await deviceEmail(bearerOf(request.headers.get("authorization")));
  if (!email) return NextResponse.json({ off: true }, { status: 401 });
  // a login that was turned off keeps nothing running on a phone either
  await refreshAccess();
  // nor does a login that may only look: its own page cannot save a reading, so its phone cannot either
  if (!isSignInAllowed(email) || isViewOnlyLogin(email) || !(await frontDoorOpen(headers))) return NextResponse.json({ off: true }, { status: 401 });
  let reading: { lat?: unknown; lng?: unknown; acc?: unknown } | null = null;
  try {
    reading = (await request.json()) as typeof reading;
  } catch {
    // no body: the question
  }
  const answer = await pingFor(email, reading, true);
  return NextResponse.json({ track: answer.track, inside: answer.inside });
}
