import type { StockReportParams } from "@/lib/types";
import { StockReport } from "@/components/stock-report";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function RetailStockPage({ searchParams }: { searchParams: Promise<StockReportParams> }) {
  const email = await requireModule("retail");
  return <StockReport email={email} title="Retail stock" base="/retail/stock" searchParams={searchParams} />;
}
