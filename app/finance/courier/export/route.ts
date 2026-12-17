import { FLAG_LABEL } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { getRun, pendingItems } from "@/lib/live/courier-recon";
import { getCourierMoney } from "@/lib/live/courier-money";
import { MARK_STATES } from "@/lib/courier-money";

export const dynamic = "force-dynamic";

// Courier reconciliation is finance data: only the finance module may download it.
export async function GET(req: Request) {
  await requireModule("finance");
  const u = new URL(req.url);
  if (u.searchParams.get("view") === "money") {
    const courier = u.searchParams.get("courier") || "";
    const { result } = await getCourierMoney();
    return csvResponse([
      ["courier", "order", "cn", "sent", "days", "value_gtech_net", "mark", "note"],
      ...result.unpaid.filter((r) => !courier || r.courier === courier).map((r) => [r.courier, r.order, r.cn, r.sent, r.days, r.value, r.mark ? MARK_STATES[r.mark] : "", r.note]),
    ], `courier-owed${courier ? "-" + courier : ""}.csv`);
  }
  if (u.searchParams.get("view") === "pending") {
    const status = u.searchParams.get("status") === "resolved" ? "resolved" : "pending";
    const { items } = await pendingItems();
    return csvResponse([
      ["cn", "order", "courier", "problem", "run", "file", "date", "gtech_dc", "value_gtech_net", "how", "awaiting_approval"],
      ...items.filter((i) => i.status === status).map((i) => [i.cn, i.order, i.courier, i.problem ? FLAG_LABEL[i.problem] : "", i.run, i.run_label, i.date, i.gtech_dc, i.amount ?? "", i.how, i.awaiting ? "yes" : ""]),
    ], `courier-${status}.csv`);
  }
  const run = await getRun(Number(u.searchParams.get("run")));
  if (!run) return new Response("Run not found", { status: 404 });
  return csvResponse([
    ["#", "cn", "order", "courier_status", "category", "date", "flag", "gtech_dc", "gtech_date", "gtech_courier", "days", "return_dc", "return_date", "matched_by"],
    ...run.result.lines.map((l) => [l.i, l.cn, l.order, l.status, l.cat, l.date, FLAG_LABEL[l.flag] || l.flag, l.dc, l.gtech_date, l.gtech_courier, l.days ?? "", l.ret_dc, l.ret_date, l.how]),
    ...run.result.gtech_only.map((g) => ["", g.cn, g.order, "", "", g.date, "In GTech for these dates, not in this file", g.dc, g.date, g.courier, "", g.ret_dc, "", ""]),
  ], `courier-run-${run.id}.csv`);
}
