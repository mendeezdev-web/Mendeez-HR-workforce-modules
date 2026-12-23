// The shimmering shapes shown where numbers are still coming. Each one is roughly the shape of what replaces it, so
// the page does not jump when it arrives. Styles (.skeleton, .skeleton-bar) are in app/globals.css.
import { cn } from "cn";
import type { CSSProperties } from "react";

const CARD = "rounded-xl bg-card ring-1 ring-foreground/10";
const BARS = [55, 72, 48, 86, 64, 93, 70, 58, 80, 66, 90, 74];

export function Shimmer({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div className={cn("skeleton rounded-md", className)} style={style} />;
}

/** The row of tabs most report pages have. */
export function TabsSkeleton() {
  return (
    <div className="flex flex-wrap gap-2">
      {[20, 24, 16, 28, 20].map((w, i) => (
        <Shimmer key={i} className="h-8" style={{ width: `${w * 4}px` }} />
      ))}
    </div>
  );
}

export function TilesSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cn(CARD, "flex flex-col gap-2 p-4")}>
          <Shimmer className="h-3 w-24" />
          <Shimmer className="h-7 w-32" />
          <Shimmer className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

/** A bar chart being worked out: the bars rise and fall until the real ones replace them. */
export function ChartSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn(CARD, "flex h-64 flex-col gap-3 p-4", className)}>
      <Shimmer className="h-3 w-40" />
      <div className="flex min-h-0 flex-1 items-end gap-2">
        {BARS.map((height, i) => (
          <div key={i} className="skeleton-bar flex-1 rounded-t-sm bg-foreground/10" style={{ height: `${height}%`, "--i": i } as CSSProperties} />
        ))}
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className={cn(CARD, "overflow-hidden")}>
      <div className="flex gap-4 border-b p-3">
        {["w-40", "w-24", "w-20", "w-24", "w-16"].map((w, i) => (
          <Shimmer key={i} className={cn("h-3", w, i > 2 && "hidden sm:block")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex gap-4 border-b p-3 last:border-b-0">
          {["w-40", "w-24", "w-20", "w-24", "w-16"].map((w, i) => (
            <Shimmer key={i} className={cn("h-4", w, i > 2 && "hidden sm:block")} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div className={cn(CARD, "flex max-w-2xl flex-col gap-4 p-4")}>
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Shimmer className="h-3 w-28" />
          <Shimmer className="h-9 w-full" />
        </div>
      ))}
      <Shimmer className="h-9 w-28" />
    </div>
  );
}

export function CardsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cn(CARD, "flex flex-col gap-3 p-4")}>
          <Shimmer className="h-32 w-full" />
          <Shimmer className="h-4 w-2/3" />
          <Shimmer className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export type SkeletonKind = "dashboard" | "table" | "form" | "detail" | "cards";

/** The body of a loading page, by what the page mostly holds. */
export function PageSkeleton({ kind }: { kind: SkeletonKind }) {
  if (kind === "table") {
    return (
      <>
        <TabsSkeleton />
        <TableSkeleton rows={10} />
      </>
    );
  }
  if (kind === "form") {
    return <FormSkeleton />;
  }
  if (kind === "detail") {
    return (
      <>
        <div className="flex flex-col gap-2">
          <Shimmer className="h-6 w-56" />
          <Shimmer className="h-3 w-80 max-w-full" />
        </div>
        <TilesSkeleton count={3} />
        <TableSkeleton rows={5} />
      </>
    );
  }
  if (kind === "cards") {
    return (
      <>
        <TabsSkeleton />
        <CardsSkeleton />
      </>
    );
  }
  return (
    <>
      <TilesSkeleton />
      <ChartSkeleton />
      <TableSkeleton rows={5} />
    </>
  );
}
