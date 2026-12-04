import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { canOpen } from "@/lib/access";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { scopeFor } from "@/lib/access-shops";
import { inScope } from "@/lib/access-scope";
import { readSession, SESSION_COOKIE } from "@/lib/services/auth";
import {
  checkPhoto,
  MAX_PHOTO_BYTES,
  readPhoto,
  saveStationPhoto,
  validStation,
  walkStore,
} from "@/lib/records/photo-files";
import { assertCanAttach, assertToday, attachPhoto, getWalk, PhotoWalkError } from "@/lib/records/photo-walk";

export const dynamic = "force-dynamic";

// The outlet walk is for people with the outlets module. The shop scope decides which shop's photos they may touch.
async function signedInEmail(): Promise<string | null> {
  const jar = await cookies();
  const email = readSession(jar.get(SESSION_COOKIE)?.value);
  if (!email) return null;
  await refreshAccess();
  if (!isSignInAllowed(email) || !canOpen(email, "outlets")) return null;
  return email;
}

// POST /api/walk/photo?walk=<walk id>&station=<key>   body: the JPEG bytes (Content-Type: image/jpeg)
export async function POST(request: Request) {
  const email = await signedInEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });

  const url = new URL(request.url);
  const walkId = url.searchParams.get("walk") || "";
  const station = url.searchParams.get("station") || "";
  const shop = walkStore(walkId);
  if (!shop) return NextResponse.json({ error: "Unknown walk." }, { status: 400 });
  if (!validStation(station)) return NextResponse.json({ error: "Unknown station." }, { status: 400 });
  if (!inScope(await scopeFor(email), shop)) {
    return NextResponse.json({ error: "You can only photograph your own shop." }, { status: 403 });
  }

  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_PHOTO_BYTES) return NextResponse.json({ error: "Photo too large (max 4 MB)." }, { status: 413 });
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const bytes = Buffer.from(await request.arrayBuffer());
  const refused = checkPhoto(contentType, bytes);
  if (refused) return NextResponse.json({ error: refused }, { status: refused.startsWith("Photo too large") ? 413 : 400 });

  try {
    // Refuse before the bytes are stored: the walk must be today's, started, and this station must still be open.
    assertToday(walkId);
    const walk = await getWalk(walkId);
    if (!walk) return NextResponse.json({ error: "That walk is not started." }, { status: 404 });
    assertCanAttach(walk, station);
    const saved = await saveStationPhoto({ walkId, station, bytes, contentType, by: email });
    await attachPhoto({ walkId, station, photoId: saved.id, bytes: bytes.length, hash: saved.sha256, by: email });
    return NextResponse.json({ ok: true, id: saved.id, sha256: saved.sha256 });
  } catch (e) {
    if (e instanceof PhotoWalkError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "The photo could not be saved. Try again." }, { status: 502 });
  }
}

// GET /api/walk/photo?id=<photo id>   the JPEG, for the shop's own people only
export async function GET(request: Request) {
  const email = await signedInEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });

  const id = new URL(request.url).searchParams.get("id") || "";
  if (!id.startsWith("PF-")) return NextResponse.json({ error: "Unknown photo." }, { status: 400 });
  try {
    const photo = await readPhoto(id);
    if (!photo) return NextResponse.json({ error: "Unknown photo." }, { status: 404 });
    if (!inScope(await scopeFor(email), photo.shop_code)) {
      return NextResponse.json({ error: "Not allowed for this shop." }, { status: 403 });
    }
    return new Response(new Uint8Array(photo.data), {
      headers: { "Content-Type": photo.content_type, "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: "The photo could not be read. Try again." }, { status: 502 });
  }
}
