import type { StockReportParams } from "@/lib/types";
import { StockReport } from "@/components/stock-report";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

// The same report as Retail stock, for people who have Planning and not Retail. Pieces and selling price only, no cost.
export default async function StockExplorerPage({ searchParams }: { searchParams: Promise<StockReportParams> }) {
  const email = await requireModule("planning");
  return <StockReport email={email} title="Stock explorer" base="/planning/stock" searchParams={searchParams} />;
}
