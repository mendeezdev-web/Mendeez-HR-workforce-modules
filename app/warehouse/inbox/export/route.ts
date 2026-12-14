import { requireModule } from "@/lib/access";
import { sheetResponse } from "@/lib/services/xlsx";
import { demandExportRows } from "@/lib/live/warehouse-inbox";

export const dynamic = "force-dynamic";

// One demand as a file: /warehouse/inbox/export?id=123 (CSV), &format=xlsx for Excel.
export async function GET(request: Request) {
  await requireModule("warehouse");
  const url = new URL(request.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return new Response("Demand number missing.", { status: 400 });
  const rows = await demandExportRows(id);
  if (!rows) return new Response("Demand not found.", { status: 404 });
  return sheetResponse(rows, `mendeez-demand-${id}`, url.searchParams.get("format"));
}
