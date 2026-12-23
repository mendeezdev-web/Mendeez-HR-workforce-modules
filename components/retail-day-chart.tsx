"use client";

// Sales by day as animated bars (recharts), with the day's target as a short line across each bar. One series, so no
// legend; hovering a bar shows that day's figures, and the table beside it on the Retail page is the text view.
import { useSyncExternalStore, type CSSProperties } from "react"
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent } from "@/components/ui/card";

type Day = { day: string; net: number; target: number | null; bills: number };

/** Heights of the stand-in bars. */
const WAITING = [55, 72, 48, 86, 64, 93, 70, 58, 80, 66, 90, 74];

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function short(value: number) {
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1) + "M";
  if (value >= 1_000) return Math.round(value / 1_000) + "k";
  return String(Math.round(value));
}

const reducedQuery = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(reducedQuery);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(reducedQuery).matches,
    () => false,
  );
}

/** The target marker: a short horizontal dash centred on the bar. */
function Dash({ cx, cy, payload }: { cx?: number; cy?: number; payload?: Day }) {
  if (cx == null || cy == null || !payload?.target) return <g />;
  return <line x1={cx - 11} x2={cx + 11} y1={cy} y2={cy} stroke="var(--foreground)" strokeWidth={2} strokeLinecap="round" />;
}

function Tip({ active, payload }: { active?: boolean; payload?: { payload: Day }[] }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const hit = row.target ? Math.round((100 * row.net) / row.target) : null;
  return (
    <div className="rounded-lg bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10">
      <p className="font-medium">{row.day}</p>
      <p className="tabular-nums">Rs {pkr.format(Math.round(row.net))}{row.target ? ` of Rs ${pkr.format(Math.round(row.target))} (${hit}%)` : ""}</p>
      <p className="text-muted-foreground">{pkr.format(row.bills)} bills</p>
    </div>
  );
}

export function DayChart({ days }: { days: Day[] }) {
  const reduced = useReducedMotion();
  if (!days.length) return null;
  const data = days;
  const every = Math.max(0, Math.ceil(data.length / 8) - 1);
  return (
    <Card size="sm" className="group relative mt-2 overflow-visible" role="img" aria-label="Sales by day against the day's target">
      <CardContent>
        {/* recharts draws nothing until it has measured the card in the browser (the server sends it empty): stand-in
            bars fill the space until the chart is there */}
        <div className="absolute inset-3 flex items-end gap-2 group-has-[.recharts-wrapper]:hidden" aria-hidden>
          {WAITING.map((height, i) => (
            <div key={i} className="skeleton-bar flex-1 rounded-t-sm bg-foreground/10" style={{ height: `${height}%`, "--i": i } as CSSProperties} />
          ))}
        </div>
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke="var(--foreground)" strokeOpacity={0.1} />
            <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(8, 10)} interval={every} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
            <YAxis tickFormatter={short} width={44} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
            <Tooltip content={<Tip />} cursor={{ fill: "var(--foreground)", fillOpacity: 0.06 }} />
            <Bar dataKey="net" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={!reduced} animationDuration={900} animationEasing="ease-out" />
            <Line dataKey="target" stroke="none" dot={<Dash />} activeDot={false} isAnimationActive={!reduced} animationBegin={500} animationDuration={600} connectNulls={false} legendType="none" />
          </ComposedChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
