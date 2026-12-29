import { STUDIO_ID, STUDIO_PATH } from "@/lib/constants";
import { NextResponse } from "next/server";
import { asQuality, generateModelImage, generateTake, studioProblem } from "@/lib/services/studio";
import { StudioError } from "@/lib/records/studio";
import { sameSite, studioUser } from "@/lib/services/studio-auth";

export const dynamic = "force-dynamic";
// One AI picture is made inside the request. A model portrait takes about 10 seconds; a frame with a model and an
// outfit to follow took 70 seconds in testing, so the limit leaves room.
export const maxDuration = 300;

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

// POST /api/creative/generate   JSON body
//   { kind: "take", frame, model_id, outfit_url, outfit_title, direction, background, quality }   a new picture for a frame
//   { kind: "model", model, view: "portrait" | "full", quality }                                  a picture of a model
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
  const quality = asQuality(body.quality);

  try {
    if (body.kind === "take") {
      const frame = str(body.frame, 30);
      const modelId = str(body.model_id, 30);
      const outfit = str(body.outfit_url, 600);
      if (!STUDIO_ID.test(frame) || (modelId && !STUDIO_ID.test(modelId))) return NextResponse.json({ error: "Bad request." }, { status: 400 });
      if (outfit && !STUDIO_PATH.test(outfit) && !outfit.startsWith("https://")) return NextResponse.json({ error: "Pick the outfit again." }, { status: 400 });
      const take = await generateTake(
        frame,
        { model_id: modelId || null, outfit_url: outfit, outfit_title: str(body.outfit_title, 200), direction: str(body.direction, 600), background: str(body.background, 300) },
        quality,
        email,
      );
      return NextResponse.json({ ok: true, take });
    }
    if (body.kind === "model") {
      const model = str(body.model, 30);
      if (!STUDIO_ID.test(model)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
      const path = await generateModelImage(model, body.view === "full" ? "full" : "portrait", quality, email);
      return NextResponse.json({ ok: true, path });
    }
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  } catch (e) {
    if (!(e instanceof StudioError)) console.warn("[studio] generate failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: studioProblem(e) }, { status: e instanceof StudioError ? 400 : 502 });
  }
}
