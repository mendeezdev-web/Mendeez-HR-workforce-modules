import { PETTY_SHEET_COLUMNS } from "@/lib/constants";
import { listPettySheets, opensPettySheets, readPettySheet, seesPettySheet } from "@/lib/services/petty-sheets";
import { xlsxResponse } from "@/lib/services/xlsx";
import { sessionEmail } from "@/lib/session";
import { STATUS } from "../shared";

export const dynamic = "force-dynamic";

const pktDay = (iso: string) => new Date(new Date(iso).getTime() + 5 * 3600_000).toISOString().slice(0, 10);

// Every line of the sheets the person may see, as Excel, or as JSON for the PDF the browser makes (?format=json).
//   ?sheet=<id>   that one sheet
//   ?all=1        every sheet, with its status; a replaced sheet is left out because its correction is there
//   (neither)     the approved sheets only
// ?month= is the month sent.
export async function GET(req: Request) {
  const email = await sessionEmail();
  if (!email || !opensPettySheets(email)) return new Response("Not allowed", { status: 403 });
  const q = new URL(req.url).searchParams;
  const month = q.get("month") || "";
  const wanted = /^\d{4}-\d{2}$/.test(month) ? month : "";
  const one = q.get("sheet");
  const all = q.get("all") === "1";
  const found = one ? [await readPettySheet(one)].filter((s) => s !== null) : (await listPettySheets()).filter((s) => (all ? s.status !== "replaced" : s.status === "approved") && pktDay(s.at).startsWith(wanted));
  const sheets = found.filter((s) => seesPettySheet(email, s)).reverse();
  if (one && !sheets.length) return new Response("Not found", { status: 404 });
  const name = `petty-cash${one ? `-${pktDay(sheets[0].at)}-${sheets[0].id.slice(0, 6)}` : `${all ? "" : "-approved"}${wanted ? `-${wanted}` : ""}`}`;
  if (q.get("format") === "json") return Response.json({ name, month: wanted, sheets }, { headers: { "Cache-Control": "no-store" } });
  return xlsxResponse(
    [
      [...PETTY_SHEET_COLUMNS.map((c) => c.label), "Status", "Bill Photos", "Submitted By", "Submitted On", "Decided By", "Decided On", "Approver Remarks", "Sheet"],
      ...sheets.flatMap((s) =>
        s.lines.map((l) => [...PETTY_SHEET_COLUMNS.map((c) => l[c.key]), STATUS[s.status].label, l.photos?.length || 0, s.by_name, pktDay(s.at), s.decided_by_name, s.decided_at ? pktDay(s.decided_at) : "", s.note, s.file_name]),
      ),
    ],
    `${name}.xlsx`,
    "Petty cash",
  );
}
