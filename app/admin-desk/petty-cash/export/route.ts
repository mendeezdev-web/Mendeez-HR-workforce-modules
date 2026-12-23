import { PETTY_SHEET_COLUMNS } from "@/lib/constants";
import { listPettySheets, opensPettySheets, seesPettySheet } from "@/lib/services/petty-sheets";
import { xlsxResponse } from "@/lib/services/xlsx";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

const pktDay = (iso: string) => new Date(new Date(iso).getTime() + 5 * 3600_000).toISOString().slice(0, 10);

// Every line of the approved sheets the person may see, with who approved it and when. ?month= is the month sent.
export async function GET(req: Request) {
  const email = await sessionEmail();
  if (!email || !opensPettySheets(email)) return new Response("Not allowed", { status: 403 });
  const month = new URL(req.url).searchParams.get("month") || "";
  const wanted = /^\d{4}-\d{2}$/.test(month) ? month : "";
  const sheets = (await listPettySheets()).filter((s) => s.status === "approved" && seesPettySheet(email, s) && pktDay(s.at).startsWith(wanted));
  return xlsxResponse(
    [
      [...PETTY_SHEET_COLUMNS.map((c) => c.label), "Submitted By", "Submitted On", "Approved By", "Approved On", "Approver Remarks", "Sheet File"],
      ...sheets.reverse().flatMap((s) =>
        s.lines.map((l) => [...PETTY_SHEET_COLUMNS.map((c) => l[c.key]), s.by_name, pktDay(s.at), s.decided_by_name, s.decided_at ? pktDay(s.decided_at) : "", s.note, s.file_name]),
      ),
    ],
    `petty-cash-approved${wanted ? "-" + wanted : ""}.xlsx`,
    "Approved petty cash",
  );
}
