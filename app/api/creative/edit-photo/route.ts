import { NextResponse } from "next/server";
import { saveLookPhoto } from "@/lib/live/edit-page";
import { MAX_PHOTO_BYTES } from "@/lib/records/photo-files";
import { sameSite, studioUser } from "@/lib/services/studio-auth";

export const dynamic = "force-dynamic";
// Shopify takes some seconds to prepare a picture, and then the page is rebuilt
export const maxDuration = 120;

// POST /api/creative/edit-photo?look=<no>&note=<text>   body: the JPEG bytes. The new photo of one look on The Edit.
export async function POST(request: Request) {
  const email = await studioUser({ write: true });
  if (!email) return NextResponse.json({ error: "Your login cannot upload photos here. Sign in again if you just had it open." }, { status: 401 });
  if (!(await sameSite(request))) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > MAX_PHOTO_BYTES) return NextResponse.json({ error: "Photo too large (max 4 MB). The old photo stays." }, { status: 413 });
  const url = new URL(request.url);
  const result = await saveLookPhoto(email, {
    look: Number(url.searchParams.get("look")) || 0,
    contentType: (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(),
    bytes: Buffer.from(await request.arrayBuffer()),
    note: url.searchParams.get("note") || "",
  });
  return result.ok ? NextResponse.json({ ok: true, message: result.message }) : NextResponse.json({ error: result.error }, { status: 400 });
}
