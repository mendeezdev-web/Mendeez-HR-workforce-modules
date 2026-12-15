import { STUDIO_PATH } from "@/lib/constants";
import { NextResponse } from "next/server";
import { getFile, signedFileUrl } from "@/lib/api/storage";
import { studioViewer } from "@/lib/services/studio-auth";

export const dynamic = "force-dynamic";

// GET /api/creative/file?p=<storage path>[&dl=<file name>]   a Creative Studio picture or clip, for people with the Creative module or the CEO room.
// A path never changes what it holds, so the browser may keep its copy.
export async function GET(request: Request) {
  const email = await studioViewer();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const url = new URL(request.url);
  const path = url.searchParams.get("p") || "";
  if (!STUDIO_PATH.test(path)) return NextResponse.json({ error: "Unknown picture." }, { status: 400 });
  const name = (url.searchParams.get("dl") || "").replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 80);
  try {
    // A video is not sent through this server: the browser is passed to a short-lived address at the file store,
    // which serves it in parts so the player can seek.
    if (path.endsWith(".mp4")) {
      return NextResponse.redirect(await signedFileUrl(path, 3600, name || undefined), { status: 302, headers: { "Cache-Control": "no-store" } });
    }
    const file = await getFile(path);
    if (!file) return NextResponse.json({ error: "Unknown picture." }, { status: 404 });
    const type = /^image\/(jpeg|png|webp)$/.test(file.contentType) ? file.contentType : "image/jpeg";
    return new Response(new Uint8Array(file.data), {
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, max-age=86400, immutable",
        ...(name ? { "Content-Disposition": `attachment; filename="${name}"` } : {}),
      },
    });
  } catch {
    return NextResponse.json({ error: "The picture could not be read. Try again." }, { status: 502 });
  }
}
