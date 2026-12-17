// Adds up closed months of profit and loss into a financial-year view. Pure.
import type { PlView } from "@/lib/types";

export type FyTotal = { revenue: number; otherIncome: number; costOfSales: number; grossProfit: number; opex: number; operatingProfit: number; financialCost: number; taxation: number; net: number; grossMargin: number | null };

export function fyTotal(months: PlView[]): FyTotal {
  const sum = (k: keyof PlView) => months.reduce((s, m) => s + (Number(m[k]) || 0), 0);
  const revenue = sum("revenue");
  const grossProfit = sum("grossProfit");
  return { revenue, otherIncome: sum("otherIncome"), costOfSales: sum("costOfSales"), grossProfit, opex: sum("opex"), operatingProfit: sum("operatingProfit"), financialCost: sum("financialCost"), taxation: sum("taxation"), net: sum("net"), grossMargin: revenue > 0 ? (grossProfit / revenue) * 100 : null };
}
