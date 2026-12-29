import { createHash } from "node:crypto";
import { EDIT_PAGE_KEY, SHOPIFY_CHANGES_TABLE } from "@/lib/constants";
import type { EditAuto, EditLook, EditPhoto, EditPhotoResult, ShopifyChange } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { checkWebPhoto, lookFileName, pageHash, photosOnPage } from "@/lib/edit-page";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { putPhotosOnEditPage, readEditPage, uploadPhoto } from "@/lib/live/shopify-write";
import { isCeoApprover } from "@/lib/powers";

// The Edit photos: Tabish uploads a look's photo here, it goes to the store's files, and the page is rebuilt with it.
//
// The rebuild is OFF until Ata switches it on, because an hourly job on the old laptop rebuilds the same page from the old
// dashboard's list, and the two must never run together. Two things keep them apart:
//   - switching on asks for the tick "the laptop job is off", and remembers the page as it was at that moment;
//   - every rebuild first checks that the page is still as this app left it. If the laptop job (or anybody) changed it, the
//     rebuild is refused and says so, until Ata looks and switches on again.

/** The looks in the page's order, each with its photos, newest first. Throws when the tables are not there yet. */
export async function loadEditLooks(): Promise<EditLook[]> {
  const [looks, photos] = await Promise.all([
    dbSelect<Omit<EditLook, "photos">>("app_edit_looks", "select=*&order=sort.asc&limit=500"),
    dbSelect<EditPhoto>("app_edit_photos", "select=*&order=id.asc"),
  ]);
  const newestFirst = [...photos].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
  return looks.map((l) => ({ ...l, photos: newestFirst.filter((p) => p.look_no === l.no) }));
}

/** The photo a look should show: the newest one that was not taken off again. */
export const chosenPhoto = (look: EditLook) => look.photos.find((p) => p.status === "ready") ?? null;

export async function editAuto(): Promise<EditAuto> {
  return (await readAppConfigRow<EditAuto>(EDIT_PAGE_KEY))?.value ?? { on: false };
}

/** The page as this app last left it, or as it was when Ata switched the rebuild on. */
async function knownPage(auto: EditAuto): Promise<string> {
  const [last] = await dbSelect<ShopifyChange>(SHOPIFY_CHANGES_TABLE, "select=*&kind=eq.page_photos&status=eq.done&order=id.desc&limit=1");
  const body = last?.live?.body;
  return typeof body === "string" && Date.parse(last.created_at) > Date.parse(auto.at || "") ? pageHash(body) : auto.page_hash || "";
}

/**
 * Puts the newest photo of every look on the page. `must` is a look that has to be on it. Photos from before the switch was
 * turned on are left out: the laptop's page did not use all of them, and nobody asked for the others.
 */
export async function rebuildEditPage(email: string, must?: number): Promise<EditPhotoResult> {
  let photos: { look: number; url: string; id: number }[];
  let known: string;
  try {
    const auto = await editAuto();
    if (!auto.on) return { ok: false, error: "The rebuild from this app is switched off, so the page was not touched." };
    photos = (await loadEditLooks()).flatMap((l) => {
      const p = chosenPhoto(l);
      return p && Date.parse(p.created_at) > Date.parse(auto.since || "") ? [{ look: l.no, url: p.url, id: p.id }] : [];
    });
    known = await knownPage(auto);
  } catch {
    return { ok: false, error: "The list of photos or the switch could not be read, so the page was not touched." };
  }
  if (!photos.length) return { ok: true, message: "No photo was uploaded since the rebuild was switched on, so the page stays as it is." };
  const done = await putPhotosOnEditPage(email, { photos: photos.map(({ look, url }) => ({ look, url })), must, known });
  if (!done.ok) return { ok: false, error: done.error };
  if (done.changed && done.looks.length) {
    // so an undo of this rebuild knows which photos it takes off
    await dbUpdate("app_edit_photos", `id=in.(${photos.filter((p) => done.looks.includes(p.look)).map((p) => p.id).join(",")})`, { page_change: done.id }).catch(() => undefined);
  }
  const what = done.changed ? `The page now shows ${done.looks.length === 1 ? `the new photo of look ${done.looks[0]}` : `new photos of looks ${done.looks.join(", ")}`}.` : "The page already shows the newest photos.";
  return { ok: true, message: [what, done.note].filter(Boolean).join(" ") };
}

/** Checks, stores and places one photo. Until it is stored nothing changes, so a failure always leaves the old photo. */
export async function saveLookPhoto(email: string, input: { look: number; contentType: string; bytes: Buffer; note: string }): Promise<EditPhotoResult> {
  const size = checkWebPhoto(input.contentType, input.bytes);
  if ("error" in size) return { ok: false, error: `${size.error} The old photo stays.` };
  let look: { no: number; name: string } | undefined;
  try {
    [look] = await dbSelect<{ no: number; name: string }>("app_edit_looks", `select=no,name&no=${eq(input.look)}&limit=1`);
  } catch {
    return { ok: false, error: "The list of looks could not be read, so nothing was uploaded. If this is new, run supabase/migrations/0026_edit_photos_and_product_approval.sql once in Supabase." };
  }
  if (!look) return { ok: false, error: "There is no such look." };

  const now = new Date();
  const stamp = new Date(now.getTime() + 5 * 3600e3).toISOString().replace(/\D/g, "").slice(0, 14);
  const file = await uploadPhoto(email, {
    slot: `look:${look.no}`,
    title: `Look ${look.no} ${look.name}`,
    sha: createHash("sha256").update(input.bytes).digest("hex"),
    fileName: lookFileName(look.no, look.name, stamp),
    alt: `MENDEEZ look ${look.name}`,
    bytes: input.bytes,
    ...size,
  });
  if (!file.ok) return { ok: false, error: `${file.error} The old photo stays.` };
  try {
    await dbInsert("app_edit_photos", [
      { look_no: look.no, shopify_id: file.target, url: String(file.live?.url || ""), ...size, bytes: input.bytes.length, note: input.note.replace(/\s+/g, " ").trim().slice(0, 300), status: "ready", created_by: email, created_at: now.toISOString() },
    ]);
  } catch {
    return { ok: false, error: "The photo reached the store's files but could not be saved to the look. The old photo stays. Upload it once more." };
  }

  const auto = await editAuto().catch(() => null);
  if (!auto?.on) return { ok: true, message: "The photo is saved. The page was not changed: the rebuild from this app is switched off." };
  const page = await rebuildEditPage(email, look.no);
  return page.ok ? { ok: true, message: `The photo is saved. ${page.message}` } : { ok: true, message: `The photo is saved, but the page still shows the old one. ${page.error}` };
}

/** Switches the automatic rebuild on or off. Ata only. Switching on takes the page as it is now for the starting point. */
export async function switchEditAuto(email: string, on: boolean): Promise<{ error: string } | null> {
  if (!isCeoApprover(email)) return { error: "Only Ata switches the rebuild on or off." };
  const at = new Date().toISOString();
  let next: EditAuto = { on: false, by: email, at };
  let row: Awaited<ReturnType<typeof readAppConfigRow<EditAuto>>>;
  try {
    row = await readAppConfigRow<EditAuto>(EDIT_PAGE_KEY);
  } catch {
    return { error: "The switch could not be read. Nothing was changed." };
  }
  if (on) {
    try {
      const page = await readEditPage();
      if (!page.exists) return { error: "The page /pages/the-edit was not found in Shopify, so the rebuild stays off." };
      const body = String(page.body);
      if (!Object.keys(photosOnPage(body)).length) return { error: "No look photo was found on the page, so it is not the page this app knows. The rebuild stays off." };
      next = { ...next, on: true, since: (row?.value.on && row.value.since) || at, page_hash: pageHash(body) };
    } catch {
      return { error: "The page could not be read from Shopify, so the rebuild stays off. Try again." };
    }
  }
  try {
    if (!(await writeAppConfigIf(EDIT_PAGE_KEY, next, email, row?.updated_at ?? null))) return { error: "Somebody else changed this a moment ago. Look again." };
    await recordConfigChange({ key: EDIT_PAGE_KEY, by: email, screen: "creative/edit", before: row?.value ?? null, after: next });
    return null;
  } catch {
    return { error: "The switch could not be saved. Nothing was changed." };
  }
}

/** After a rebuild was undone, its photos are not chosen again, or the next upload would put them back. */
export async function photosTakenOff(changeId: number): Promise<void> {
  await dbUpdate("app_edit_photos", `page_change=${eq(changeId)}`, { status: "taken_off" });
}
