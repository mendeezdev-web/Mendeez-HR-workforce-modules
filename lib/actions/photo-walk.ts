"use server";

// Photo walk actions for the outlets page: start the day's walk, skip a station, confirm a shop's location.
// Each one checks the sign-in, the outlets module and the shop scope before it writes.
import { revalidatePath } from "next/cache";
import { person, requireModule, shopLock } from "@/lib/access";
import { inScope } from "@/lib/access-scope";
import { scopeFor } from "@/lib/access-shops";
import { defectAction, type Defect } from "@/lib/records/photo-defects";
import { complaintCount, confirmPin, finishWalk, PhotoWalkError, reviewStation, saveVisit, shelfLinesFor, skipStation, startWalk } from "@/lib/records/photo-walk";
import { forgetRetailVisits } from "@/lib/live/retail-visits";
import { pktToday } from "@/lib/services/dates";

export type WalkResult = { ok: true } | { ok: false; error: string };

// A shop login walks only its own shop. Anyone else walks the shops in their scope. `headOffice` is true when the scope
// covers every shop (head office and the area manager); only they can confirm a shop's location.
async function who(email: string, store: string): Promise<{ headOffice: boolean }> {
  const lock = shopLock(email);
  if (lock) {
    if (lock !== store) throw new PhotoWalkError(403, "Not your shop.");
    return { headOffice: false };
  }
  const scope = await scopeFor(email);
  if (!inScope(scope, store)) throw new PhotoWalkError(403, "Not allowed for this shop.");
  return { headOffice: scope.all };
}

function failure(e: unknown): WalkResult {
  if (e instanceof PhotoWalkError) return { ok: false, error: e.message };
  return { ok: false, error: "That did not save. Try again." };
}

export async function startWalkAction(store: string, lat: number | null, lng: number | null, acc: number | null): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    const { headOffice } = await who(email, store);
    await startWalk({ store, by: email, byName: person(email)?.name || email, lat, lng, acc, headOffice });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function skipStationAction(store: string, station: string, reason: string): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    await who(email, store);
    await skipStation({ walkId: `PW-${store}-${pktToday()}`, station, reason: String(reason || ""), by: email });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function confirmPinAction(store: string, lat: number | null, lng: number | null, acc: number | null): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    const { headOffice } = await who(email, store);
    if (!headOffice) throw new PhotoWalkError(403, "Only head office can confirm a shop location.");
    await confirmPin({ store, lat, lng, acc, by: email });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

/** Finishes today's walk: the form (category, note) and the manager's remarks. Every station must be done or skipped first. */
export async function finishWalkAction(store: string, category: string, note: string, remarks: unknown): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    await who(email, store);
    await finishWalk({ walkId: `PW-${store}-${pktToday()}`, by: email, category, note, remarks, complaints: await complaintCount(store) });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

/**
 * A shop says a defect is fixed; head office closes it, reopens it or sets its category. Only head office may do the latter three.
 */
export async function defectChangeAction(
  store: string,
  id: string,
  action: "fixed" | "close" | "reopen" | "category",
  note: string,
  category: string,
): Promise<{ ok: true; defect: Defect } | { ok: false; error: string }> {
  const email = await requireModule("outlets");
  try {
    const { headOffice } = await who(email, store);
    const defect = await defectAction({ id, action, by: email, canCloseDefects: headOffice, store, note, category });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true, defect };
  } catch (e) {
    if (e instanceof PhotoWalkError) return { ok: false, error: e.message };
    return { ok: false, error: "That did not save. Try again." };
  }
}

// ---- head office's ASM visit: the same walk record, with the visit plan, the visit form and the reviews ----

const visitId = (store: string) => `PWA-${store}-${pktToday()}`;

// Head office runs a visit at any shop, a regional manager at the shops of their territory (as on the finance
// dashboard's Store visits). Checked again on the server for every visit action.
async function visitBy(email: string, store: string): Promise<void> {
  const { headOffice } = await who(email, store);
  if (!headOffice && !runsVisits(email)) throw new PhotoWalkError(403, "Only head office or the regional manager runs an ASM visit.");
}

function runsVisits(email: string) {
  return !shopLock(email) && person(email)?.role === "regional_manager";
}

export async function startVisitAction(store: string, lat: number | null, lng: number | null, acc: number | null): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    await visitBy(email, store);
    await startWalk({
      store,
      by: email,
      byName: person(email)?.name || email,
      lat,
      lng,
      acc,
      headOffice: true,
      role: "asm",
      visit: { shelf: await shelfLinesFor(store), complaints: await complaintCount(store) },
    });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function saveVisitAction(store: string, raw: unknown): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    await visitBy(email, store);
    await saveVisit({ walkId: visitId(store), by: email, raw, complaints: await complaintCount(store) });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function reviewVisitStationAction(store: string, station: string, ok: boolean, note: string): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    await visitBy(email, store);
    await reviewStation({ walkId: visitId(store), station, by: email, ok: ok === true, note: String(note || "") });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function skipVisitStationAction(store: string, station: string, reason: string): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    await visitBy(email, store);
    await skipStation({ walkId: visitId(store), station, reason: String(reason || ""), by: email });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function finishVisitAction(store: string, category: string, note: string): Promise<WalkResult> {
  const email = await requireModule("outlets");
  try {
    await visitBy(email, store);
    await finishWalk({ walkId: visitId(store), by: email, category, note, remarks: null, complaints: await complaintCount(store) });
    revalidatePath("/outlets/walk");
    forgetRetailVisits();
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}
