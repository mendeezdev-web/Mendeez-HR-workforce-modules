import { NextResponse } from "next/server";
import { addDraftPhoto } from "@/lib/live/product-uploader";
import { MAX_PHOTO_BYTES } from "@/lib/records/photo-files";
import { sameSite, uploaderUser } from "@/lib/services/studio-auth";

export const dynamic = "force-dynamic";
// Shopify takes some seconds to prepare a picture
export const maxDuration = 120;

// POST /api/creative/product-photo?batch=<id>&position=<row>   body: the JPEG bytes. Adds one photo to a DRAFT product.
export async function POST(request: Request) {
  const email = await uploaderUser({ write: true });
  if (!email) return NextResponse.json({ error: "Your login cannot add photos here. Sign in again if you just had it open." }, { status: 401 });
  if (!(await sameSite(request))) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > MAX_PHOTO_BYTES) return NextResponse.json({ error: "Photo too large (max 4 MB)." }, { status: 413 });
  const url = new URL(request.url);
  const result = await addDraftPhoto(email, {
    batch: Number(url.searchParams.get("batch")) || 0,
    position: Number(url.searchParams.get("position")) || 0,
    contentType: (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(),
    bytes: Buffer.from(await request.arrayBuffer()),
  });
  return "error" in result ? NextResponse.json({ error: result.error }, { status: 400 }) : NextResponse.json({ ok: true, message: result.message });
}
