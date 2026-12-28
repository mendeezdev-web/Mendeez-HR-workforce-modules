import { sheetPhotos } from "@/lib/petty-sheet";
import { opensPettySheets, readPettyPhoto, readPettySheet, seesPettySheet } from "@/lib/services/petty-sheets";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// One bill photo, only through a sheet that holds it and that the person may see.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; photo: string }> }) {
  const email = await sessionEmail();
  if (!email || !opensPettySheets(email)) return new Response("Not allowed", { status: 403 });
  const { id, photo } = await params;
  const sheet = await readPettySheet(id);
  if (!sheet || !seesPettySheet(email, sheet) || !sheetPhotos(sheet.lines).some((p) => p.id === photo)) return new Response("Not found", { status: 404 });
  const bytes = await readPettyPhoto(photo);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
