import { requireModule, shopLock } from "@/lib/access";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

function cell(value: unknown) {
  if (value == null) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csv(headers: string[], rows: unknown[][]) {
  return [headers, ...rows].map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}

export async function GET(request: Request) {
  const who = await requireModule("outlets");
  const url = new URL(request.url);
  const type = url.searchParams.get("type") === "managers" ? "managers" : "staff";

  const locked = shopLock(who);
  const requested = url.searchParams.get("shop") || "";
  const chosen = locked ? shopByCode(locked) : requested && requested !== "all" ? shopByCode(requested) : undefined;

  const feed = await getCommissionV2();
  const inScope = (code: string) => !chosen || code === chosen.code;

  let body: string;
  let name: string;
  if (type === "managers") {
    const rows = (feed.managers || []).filter((row) => inScope(row.store_code));
    body = csv(
      ["Manager", "Shop", "Shop code", "Shop target", "Shop sales", "Achieved %", "Band", "Manager reward"],
      rows.map((row) => [row.name, row.store, row.store_code, row.shop_target, row.shop_net, row.shop_achievement, row.band, row.manager_pay]),
    );
    name = "managers";
  } else {
    const rows = ((feed.staff || []) as unknown as {
      name: string; store: string; store_code: string; target: number; net: number; achievement: number | null;
      base: number; bounty: number; head_office: number; till_cash: number; proj_achievement: number | null; off_roster?: boolean;
    }[]).filter((row) => inScope(row.store_code));
    body = csv(
      ["Salesperson", "Shop", "Shop code", "Target", "Sales", "Achieved %", "Base reward", "Old-stock bounty", "Head-office reward", "Till cash", "Month-end pace %", "Off roster"],
      rows.map((row) => [row.name, row.store, row.store_code, row.target, row.net, row.achievement, row.base, row.bounty, row.head_office, row.till_cash, row.proj_achievement, row.off_roster ? "yes" : "no"]),
    );
    name = "salespeople";
  }

  const stamp = feed.month || "current";
  const scope = chosen ? chosen.code : "all-shops";
  return new Response("\uFEFF" + body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="commission-${name}-${scope}-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
