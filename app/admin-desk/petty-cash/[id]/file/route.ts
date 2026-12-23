import { opensPettySheets, readPettySheet, readPettySheetFile, seesPettySheet } from "@/lib/services/petty-sheets";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// The Excel file exactly as it was uploaded.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const email = await sessionEmail();
  if (!email || !opensPettySheets(email)) return new Response("Not allowed", { status: 403 });
  const { id } = await params;
  const sheet = await readPettySheet(id);
  if (!sheet || !seesPettySheet(email, sheet)) return new Response("Not found", { status: 404 });
  const file = await readPettySheetFile(id);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(file as unknown as BodyInit, {
    headers: {
      "Content-Type": /\.xlsx$/i.test(sheet.file_name) ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/vnd.ms-excel",
      "Content-Disposition": `attachment; filename="${sheet.file_name.replace(/[^\w.-]+/g, "-")}"`,
      "Cache-Control": "no-store",
    },
  });
}
