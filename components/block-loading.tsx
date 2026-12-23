import { LoadingStatus } from "@/components/loading/loading-status";
import { ChartSkeleton, TableSkeleton, TilesSkeleton } from "@/components/loading/skeletons";

/**
 * The placeholder a block shows until its own numbers are in (inside a Suspense boundary). `kind` picks the shapes:
 * "table", "tiles", "chart", or "dashboard" (figure tiles over a table).
 */
export function BlockLoading({ label, kind = "table" }: { label: string; kind?: "table" | "tiles" | "chart" | "dashboard" }) {
  // "Today's sales" reads "today's sales" mid-sentence; "PO approval" and "GTech" keep their capitals.
  const words = label.replace(/^[A-Z](?=[a-z])/, (first) => first.toLowerCase());
  return (
    <div className="mt-6 flex flex-col gap-3">
      <LoadingStatus text={`Loading ${words}…`} />
      {kind === "tiles" || kind === "dashboard" ? <TilesSkeleton /> : null}
      {kind === "chart" ? <ChartSkeleton className="h-52" /> : null}
      {kind === "table" || kind === "dashboard" ? <TableSkeleton rows={4} /> : null}
    </div>
  );
}
