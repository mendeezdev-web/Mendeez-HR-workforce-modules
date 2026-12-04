// Profit and loss by line, from the general-ledger month (lib/api/gl.ts). Pure: no I/O.
// The ledger groups accounts into sections. This file says which section is revenue, cost of sales, overhead and so on,
// and works out the subtotals from them. It does not store anything.
import type { GlLine } from "@/lib/api/gl";

export type PlGroup = "revenue" | "other" | "cogs" | "opex" | "below";

const GROUP: Record<string, PlGroup> = {
  Revenue: "revenue",
  "Other Income": "other",
  "Cost of Sales": "cogs",
  "Administrative Expenses": "opex",
  "Selling Expenses": "opex",
  "Marketing Expenses": "opex",
  "Financial Cost": "below",
  Taxation: "below",
};

export type PlRow = { label: string; amount: number; group: PlGroup; share: number | null };

export type PlView = {
  rows: PlRow[];
  revenue: number;
  otherIncome: number;
  costOfSales: number;
  grossProfit: number;
  grossMargin: number | null; // percent of revenue; null when there is no revenue
  opex: number;
  operatingProfit: number;
  financialCost: number;
  taxation: number;
  net: number;
  adjustment: number | null;
  netAfterAdjustment: number | null;
};

/** The line's group. An unknown ledger section counts as overhead, so it is never dropped from the net. */
export function groupOf(label: string): PlGroup {
  return GROUP[label] ?? "opex";
}

export function buildPl(lines: GlLine[], adjustment: number | null): PlView {
  const sum = (g: PlGroup) => lines.filter((l) => groupOf(l.label) === g).reduce((s, l) => s + l.amount, 0);
  const revenue = sum("revenue");
  const otherIncome = sum("other");
  const costOfSales = sum("cogs");
  const opex = sum("opex");
  const financialCost = lines.filter((l) => l.label === "Financial Cost").reduce((s, l) => s + l.amount, 0);
  const taxation = lines.filter((l) => l.label === "Taxation").reduce((s, l) => s + l.amount, 0);
  const grossProfit = revenue - costOfSales;
  const operatingProfit = grossProfit + otherIncome - opex;
  const net = operatingProfit - financialCost - taxation;
  const share = (amount: number) => (revenue > 0 ? (amount / revenue) * 100 : null);
  const rows: PlRow[] = lines.map((l) => ({ label: l.label, amount: l.amount, group: groupOf(l.label), share: share(l.amount) }));
  return {
    rows,
    revenue,
    otherIncome,
    costOfSales,
    grossProfit,
    grossMargin: revenue > 0 ? (grossProfit / revenue) * 100 : null,
    opex,
    operatingProfit,
    financialCost,
    taxation,
    net,
    adjustment,
    netAfterAdjustment: adjustment == null ? null : net + adjustment,
  };
}
