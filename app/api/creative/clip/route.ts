import { STUDIO_ID } from "@/lib/constants";
import { NextResponse } from "next/server";
import { StudioError } from "@/lib/records/studio";
import { checkClip, startClip, videoProblem } from "@/lib/services/studio-video";
import { VideoApiError } from "@/lib/api/video-types";
import { sameSite, studioUser } from "@/lib/services/studio-auth";

export const dynamic = "force-dynamic";
// Starting a clip sends the picture to the video service; a check may copy the finished video into storage.
export const maxDuration = 300;

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

// POST /api/creative/clip   JSON { frame, model, seconds, resolution, movement, camera, note }   asks for a clip of the frame's chosen picture
export async function POST(request: Request) {
  const email = await studioUser({ write: true });
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!(await sameSite(request))) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const frame = str(body.frame, 30);
  if (!STUDIO_ID.test(frame)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try {
    const clip = await startClip(
      { frameId: frame, model: str(body.model, 40), seconds: Number(body.seconds) || 5, resolution: str(body.resolution, 10), movement: str(body.movement, 30), camera: str(body.camera, 30), note: str(body.note, 400) },
      email,
    );
    return NextResponse.json({ ok: true, clip });
  } catch (e) {
    const known = e instanceof StudioError || e instanceof VideoApiError;
    if (!known) console.warn("[studio] clip start failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: videoProblem(e) }, { status: known ? 400 : 502 });
  }
}

// GET /api/creative/clip?id=<clip id>   where the clip stands now. The screen asks every few seconds while it is being made.
export async function GET(request: Request) {
  const email = await studioUser();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!STUDIO_ID.test(id)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try {
    const clip = await checkClip(id);
    if (!clip) return NextResponse.json({ error: "That clip is gone." }, { status: 404 });
    return NextResponse.json({ ok: true, status: clip.status, error: clip.error });
  } catch {
    return NextResponse.json({ error: "The clip could not be checked. It will be tried again." }, { status: 502 });
  }
}
