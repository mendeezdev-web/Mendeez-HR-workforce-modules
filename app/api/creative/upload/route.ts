import { STUDIO_ADS_PER_FRAME, STUDIO_ID, STUDIO_MAX_UPLOAD_BYTES } from "@/lib/constants";
import { NextResponse } from "next/server";
import { putFile, removeFiles } from "@/lib/api/storage";
import { addFrame, addModelImage, getFrame, getModel, getProject, StudioError, studioId } from "@/lib/records/studio";
import { addAd, listProjectAds } from "@/lib/records/studio-ads";
import { sameSite, studioUser } from "@/lib/services/studio-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/creative/upload   body: the JPEG bytes (the browser shrinks and re-encodes every picture first)
//   ?kind=frame&project=<id>&w=<px>&h=<px>   a reference frame; adds it to the end of the storyboard
//   ?kind=model&model=<id>                   a photo of a model
//   ?kind=outfit&frame=<id>                  an outfit photo for one frame; answers with its path, the form keeps it
//   ?kind=ad&frame=<id>&size=<4:5>&headline= a finished photo ad for one frame; it then shows in the Studio and the CEO room
export async function POST(request: Request) {
  const email = await studioUser({ write: true });
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!(await sameSite(request))) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") || "";
  const id = (key: string) => {
    const v = url.searchParams.get(key) || "";
    return STUDIO_ID.test(v) ? v : "";
  };

  if (Number(request.headers.get("content-length") || 0) > STUDIO_MAX_UPLOAD_BYTES) return NextResponse.json({ error: "Picture too large (max 4 MB)." }, { status: 413 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0) return NextResponse.json({ error: "Empty picture." }, { status: 400 });
  if (bytes.length > STUDIO_MAX_UPLOAD_BYTES) return NextResponse.json({ error: "Picture too large (max 4 MB)." }, { status: 413 });
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return NextResponse.json({ error: "That is not a JPEG picture." }, { status: 400 });

  let path = "";
  try {
    if (kind === "frame") {
      const project = await getProject(id("project"));
      if (!project) return NextResponse.json({ error: "That ad is gone." }, { status: 404 });
      const frameId = studioId();
      path = `frames/${project.id}/${frameId}/ref.jpg`;
      await putFile(path, bytes, "image/jpeg");
      const side = (key: string) => Math.max(0, Math.min(20000, Math.round(Number(url.searchParams.get(key)) || 0)));
      await addFrame({ id: frameId, projectId: project.id, refPath: path, width: side("w"), height: side("h"), by: email });
      return NextResponse.json({ ok: true, id: frameId, path });
    }
    if (kind === "model") {
      const model = await getModel(id("model"));
      if (!model) return NextResponse.json({ error: "That model is gone." }, { status: 404 });
      path = `models/${model.id}/up-${studioId()}.jpg`;
      await putFile(path, bytes, "image/jpeg");
      await addModelImage(model.id, path);
      return NextResponse.json({ ok: true, path });
    }
    if (kind === "outfit") {
      const frame = await getFrame(id("frame"));
      if (!frame) return NextResponse.json({ error: "That frame is gone." }, { status: 404 });
      path = `frames/${frame.project_id}/${frame.id}/outfit-${studioId()}.jpg`;
      await putFile(path, bytes, "image/jpeg");
      return NextResponse.json({ ok: true, path });
    }
    if (kind === "ad") {
      const frame = await getFrame(id("frame"));
      if (!frame) return NextResponse.json({ error: "That frame is gone." }, { status: 404 });
      const saved = (await listProjectAds(frame.project_id)).filter((a) => a.frame_id === frame.id);
      if (saved.length >= STUDIO_ADS_PER_FRAME) throw new StudioError(`A frame keeps at most ${STUDIO_ADS_PER_FRAME} saved ads. Delete one first.`);
      const adId = studioId();
      path = `frames/${frame.project_id}/${frame.id}/ad-${adId}.jpg`;
      await putFile(path, bytes, "image/jpeg");
      const ad = await addAd({ id: adId, projectId: frame.project_id, frameId: frame.id, path, size: url.searchParams.get("size") || "", headline: url.searchParams.get("headline") || "", by: email });
      return NextResponse.json({ ok: true, id: ad.id, path });
    }
    return NextResponse.json({ error: "Unknown upload." }, { status: 400 });
  } catch (e) {
    // The file was stored but its record was refused (a full storyboard, a full model): do not leave the file behind.
    if (path && kind !== "outfit") await removeFiles([path]).catch(() => undefined);
    if (e instanceof StudioError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.warn("[studio] upload failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The picture could not be saved. Try again." }, { status: 502 });
  }
}
