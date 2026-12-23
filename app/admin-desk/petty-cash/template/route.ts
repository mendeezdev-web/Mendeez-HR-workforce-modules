import { PETTY_SHEET_COLUMNS } from "@/lib/constants";
import { opensPettySheets } from "@/lib/services/petty-sheets";
import { xlsxBytes } from "@/lib/services/xlsx";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// The blank standard sheet: the nine columns with their widths, Date shown as DD-MM-YYYY and Amount with separators.
// No sample lines, so nothing made up can be sent by mistake.
export async function GET() {
  const email = await sessionEmail();
  if (!email || !opensPettySheets(email)) return new Response("Not allowed", { status: 403 });
  const bytes = xlsxBytes(
    [PETTY_SHEET_COLUMNS.map((c) => c.label)],
    "Petty Cash",
    PETTY_SHEET_COLUMNS.map((c) => ({ width: c.width, format: "format" in c ? c.format : undefined })),
  );
  return new Response(bytes as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="petty-cash-template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
