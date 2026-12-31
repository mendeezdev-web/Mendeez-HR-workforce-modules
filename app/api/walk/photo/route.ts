import { DUP_BITS, FINGERPRINT, READ_ONLY_MODULE_NOTE, READ_ONLY_NOTE, READ_ONLY_ROLE_NOTE, SYSTEM_PROMPT } from "@/lib/constants";
import type { Attempt } from "@/lib/types";
import { after, NextResponse } from "next/server";
import { canOpen, person, shopLock } from "@/lib/access";
import { scopeFor } from "@/lib/access-shops";
import { inScope } from "@/lib/access-scope";
import { isModuleClosed, isReadOnlyLogin, isReadOnlyRole, sessionEmail } from "@/lib/session";
import { notify } from "@/lib/cron/notify";
import { profileFor } from "@/lib/photo-walk/defs";
import { hamming, needsRetake, parseVerdict, rubricFor, stationScore } from "@/lib/photo-walk/verdict";
import { runVision } from "@/lib/photo-walk/vision";
import {
  checkPhoto,
  MAX_PHOTO_BYTES,
  readPhoto,
  saveStationPhoto,
  validStation,
  walkStore,
} from "@/lib/records/photo-files";
import { assertCanAttach, assertToday, getWalk, PhotoWalkError, recentHashes, recordAttempt, referencesFor } from "@/lib/records/photo-walk";
import { openDefects } from "@/lib/records/photo-defects";

export const dynamic = "force-dynamic";
// The picture check (a vision call of up to a minute) runs inside this request.
export const maxDuration = 120;

/** The request body as bytes, or null when it is longer than `max`. */
async function readCapped(request: Request, max: number): Promise<Buffer | null> {
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

// The outlet walk is for people with the outlets module. The shop scope decides which shop's photos they may touch.
async function signedInEmail(): Promise<string | null> {
  const email = await sessionEmail();
  if (!email || !canOpen(email, "outlets")) return null;
  return email;
}

// POST /api/walk/photo?walk=<walk id>&station=<key>&hash=<16 hex picture fingerprint>   body: the JPEG bytes
// The phone computes the fingerprint (average hash) from the picture it is sending; it is used only for the duplicate check.
export async function POST(request: Request) {
  const email = await signedInEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (isReadOnlyLogin(email)) return NextResponse.json({ error: READ_ONLY_NOTE }, { status: 403 });
  if (isReadOnlyRole(email)) return NextResponse.json({ error: READ_ONLY_ROLE_NOTE }, { status: 403 });
  if (isModuleClosed("outlets")) return NextResponse.json({ error: READ_ONLY_MODULE_NOTE }, { status: 403 });

  // A browser sends Origin on a cross-site POST: refuse one that is not this site (the cookie is SameSite=Lax as well).
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== (request.headers.get("host") || new URL(request.url).host)) return NextResponse.json({ error: "Not allowed from another site." }, { status: 403 });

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
  // Read the body up to the limit only, so a request that sends no content-length cannot make the server hold more.
  const bytes = await readCapped(request, MAX_PHOTO_BYTES);
  if (!bytes) return NextResponse.json({ error: "Photo too large (max 4 MB)." }, { status: 413 });
  const refused = checkPhoto(contentType, bytes);
  if (refused) return NextResponse.json({ error: refused }, { status: refused.startsWith("Photo too large") ? 413 : 400 });

  const fingerprint = FINGERPRINT.test(url.searchParams.get("hash") || "") ? (url.searchParams.get("hash") as string) : null;

  try {
    // Refuse before anything is stored: the walk must be today's, started, and this station must still be open.
    assertToday(walkId);
    const walk = await getWalk(walkId);
    if (!walk) return NextResponse.json({ error: "That walk is not started." }, { status: 404 });
    // The ASM visit's pictures belong to whoever runs the visit: head office at any shop, or a regional manager at the
    // shops of their territory (the same rule as starting, saving and finishing the visit in lib/actions/photo-walk.ts).
    // A shop login cannot post them even for its own shop. Regional managers were refused here before, so their visit
    // pictures never saved and the visit could not be finished.
    if (walk.role === "asm") {
      const headOffice = (await scopeFor(email)).all;
      const regional = !shopLock(email) && person(email)?.role === "regional_manager";
      if (!headOffice && !regional) return NextResponse.json({ error: "Only head office or the regional manager takes the visit pictures." }, { status: 403 });
    }
    assertCanAttach(walk, station);

    // Duplicate: the same picture at this station on an earlier day (within DUP_BITS of the fingerprint).
    let dup: Attempt["dup"] = null;
    if (fingerprint) {
      for (const h of await recentHashes(shop, walk.date)) {
        if (h.station !== station) continue;
        const bits = hamming(h.hash, fingerprint);
        if (bits !== null && bits <= DUP_BITS && (!dup || bits < dup.bits)) dup = { date: h.date, station, bits };
      }
    }

    // The check: today's picture, the shop's reference picture when there is one, and the open earlier findings here.
    const refs = await referencesFor(shop, walk.date);
    const ref = refs[station] ?? null;
    const refPhoto = ref ? await readPhoto(ref.photo_id) : null;
    const refUsed = ref && refPhoto ? ref : null;
    const open = await openDefects(shop, station);

    let verdict: ReturnType<typeof parseVerdict> = null;
    let aiError: string | null = null;
    if (!dup) {
      try {
        const text = await runVision({
          system: SYSTEM_PROMPT,
          prompt: rubricFor(station, walk.date, profileFor(shop), refUsed ? refUsed.date : null, open.map((d) => d.text)),
          images: [
            { data: bytes.toString("base64"), mediaType: "image/jpeg" },
            ...(refUsed && refPhoto ? [{ data: refPhoto.data.toString("base64"), mediaType: "image/jpeg" as const }] : []),
          ],
        });
        verdict = parseVerdict(text);
        if (!verdict) aiError = "The check did not return a readable answer.";
      } catch {
        aiError = "The check could not run.";
      }
    }

    const retakeReason = needsRetake(verdict, !!dup);
    const rechecks = open.map((d, i) => ({ id: d.id, present: verdict?.rechecks.find((r) => r.n === i + 1)?.present ?? null }));

    const saved = await saveStationPhoto({ walkId, station, bytes, contentType, by: email });
    const result = await recordAttempt({
      walkId,
      station,
      photoId: saved.id,
      bytes: bytes.length,
      hash: fingerprint ?? "",
      by: email,
      verdict,
      aiError,
      dup,
      retakeReason,
      reference: refUsed ? { photo_id: refUsed.photo_id, date: refUsed.date } : null,
      rechecks,
    });

    const critical = verdict?.issues.filter((i) => i.severity === "critical") ?? [];
    if (critical.length) {
      // after the answer, so the shop does not wait; the server stays up until it is sent
      after(() => notify(`Photo walk ${shop} ${station}`, critical.map((i) => i.text).join("; "), { priority: "high", tags: "warning", url: `/outlets/walk?shop=${shop}&date=${walk.date}` }).catch(() => false));
    }

    return NextResponse.json({
      ok: true,
      id: saved.id,
      sha256: saved.sha256,
      status: result.status,
      forced: result.forced,
      retakesLeft: result.retakesLeft,
      // Why the photo was refused (retake), or why it was accepted with a flag (forced).
      reason: retakeReason,
      score: stationScore(verdict),
      issues: verdict?.issues.map((i) => i.text) ?? [],
      aiError,
    });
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
