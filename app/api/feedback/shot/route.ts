import { FEEDBACK_SHOT_MAX_BYTES, FEEDBACK_SHOTS_PER_HOUR, READ_ONLY_ROLE_NOTE } from "@/lib/constants";
import { getFile, putFile } from "@/lib/api/storage";
import { isViewOnlyLogin, sessionEmail } from "@/lib/session";
import { mayOpenShot, newShotPath } from "@/lib/services/feedback";
import { sameSite } from "@/lib/services/studio-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Feedback screenshots, kept in the private storage bucket.
//   POST /api/feedback/shot          body: JPEG bytes (the browser shrinks and re-encodes every picture first)
//                                    answers { ok, path }; the form sends the path with the feedback
//   GET  /api/feedback/shot?p=<path> the picture, for its sender or an admin (lib/services/feedback mayOpenShot)
// Any signed-in login may upload, up to FEEDBACK_SHOTS_PER_HOUR an hour.
const recent = new Map<string, number[]>();

export async function POST(req: Request) {
  const email = await sessionEmail();
  if (!email) return Response.json({ ok: false, error: "Sign in again, then try." }, { status: 401 });
  if (isViewOnlyLogin(email)) return Response.json({ ok: false, error: READ_ONLY_ROLE_NOTE }, { status: 403 });
  if (!(await sameSite(req))) return Response.json({ ok: false, error: "Not allowed." }, { status: 403 });
  const now = Date.now();
  const mine = (recent.get(email) || []).filter((t) => now - t < 3_600_000);
  if (mine.length >= FEEDBACK_SHOTS_PER_HOUR) return Response.json({ ok: false, error: "Too many screenshots this hour. Try again later." }, { status: 429 });
  if (Number(req.headers.get("content-length") || 0) > FEEDBACK_SHOT_MAX_BYTES) return Response.json({ ok: false, error: "That picture is too large." }, { status: 413 });
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length < 100) return Response.json({ ok: false, error: "That picture is empty." }, { status: 400 });
  if (bytes.length > FEEDBACK_SHOT_MAX_BYTES) return Response.json({ ok: false, error: "That picture is too large." }, { status: 413 });
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return Response.json({ ok: false, error: "That is not a picture." }, { status: 415 });
  recent.set(email, [...mine, now]);
  const path = newShotPath(email);
  try {
    await putFile(path, bytes, "image/jpeg");
    return Response.json({ ok: true, path });
  } catch (e) {
    console.warn("[feedback] screenshot not saved:", e instanceof Error ? e.message : e);
    return Response.json({ ok: false, error: "The screenshot could not be saved. Try again." }, { status: 502 });
  }
}

export async function GET(req: Request) {
  const email = await sessionEmail();
  if (!email) return new Response("Sign in again.", { status: 401 });
  const path = new URL(req.url).searchParams.get("p") || "";
  if (!mayOpenShot(email, path)) return new Response("Not found.", { status: 404 });
  try {
    const file = await getFile(path);
    if (!file) return new Response("Not found.", { status: 404 });
    return new Response(new Uint8Array(file.data), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
    });
  } catch (e) {
    console.warn("[feedback] screenshot not read:", e instanceof Error ? e.message : e);
    return new Response("Could not be read.", { status: 502 });
  }
}
