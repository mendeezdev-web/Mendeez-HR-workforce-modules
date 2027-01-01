"use client";

// Every graph in the app, drawn with recharts: bars grow, lines draw themselves, and a changed figure slides to its new
// place. Recharts keeps still by itself for people who ask their device for less motion (isAnimationActive "auto").
// Plain data in, so a server page can hand it over.
import { type CSSProperties, type ReactElement, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, Rectangle, ReferenceLine, ResponsiveContainer, Tooltip, usePlotArea, XAxis, YAxis, type BarShapeProps, type DotItemDotProps } from "recharts";
import { cn } from "cn";
import type { PoasPoint } from "@/lib/types";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (value: number) => "Rs\u00a0" + pkr.format(Math.round(value));

/** An axis figure: 1.05M, 350k, 900 */
function short(value: number) {
  if (value >= 1_000_000) return Number((value / 1_000_000).toFixed(2)) + "M";
  if (value >= 1_000) return Number((value / 1_000).toFixed(1)) + "k";
  return String(Math.round(value));
}

/** "Mon 14 Dec" */
const dayText = (day: string) => new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");

const INK = "var(--primary)";
const PALE = "color-mix(in oklab, var(--foreground) 22%, transparent)";
const TARGET = "var(--color-amber-500)";
const TICK = { fill: "var(--muted-foreground)", fontSize: 11 };
const HAIRLINE = { stroke: "var(--foreground)", strokeOpacity: 0.3 };
const BAND = { fill: "var(--foreground)", fillOpacity: 0.06, stroke: "none" };
const AXIS = { tickLine: false, axisLine: false, tick: TICK } as const;
const MARGIN = { top: 12, right: 8, bottom: 0, left: 0 };

/** Heights of the stand-in bars. */
const WAITING = [55, 72, 48, 86, 64, 93, 70, 58, 80, 66, 90, 74];

/** Recharts draws nothing until it has measured its box in the browser: stand-in bars fill the space until then. */
function Frame({ label, height, children }: { label: string; height: number; children: ReactElement }) {
  return (
    <div role="group" aria-label={label} className="group relative [&_.recharts-bar-rectangle]:transition-opacity [&_.recharts-bar-rectangle:hover]:opacity-75" style={{ height }}>
      <div className="absolute inset-0 flex items-end gap-2 group-has-[.recharts-wrapper]:hidden" aria-hidden>
        {WAITING.map((h, i) => (
          <div key={i} className="skeleton-bar flex-1 rounded-t-sm bg-foreground/10" style={{ height: `${h}%`, "--i": i } as CSSProperties} />
        ))}
      </div>
      <ResponsiveContainer width="100%" height={height}>{children}</ResponsiveContainer>
    </div>
  );
}

function Key({ items }: { items: { color: string; label: string; line?: boolean }[] }) {
  return (
    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          <i className={cn("inline-block w-3 rounded-sm", item.line ? "h-0.5" : "h-2.5")} style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </p>
  );
}

function TipBox({ title, rows, note }: { title: string; rows: { color?: string; value: string; label: string }[]; note?: ReactNode }) {
  return (
    <div className="rounded-lg bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10">
      <p className="mb-1 text-muted-foreground">{title}</p>
      {rows.map((row) => (
        <p key={row.label} className="flex items-center gap-2">
          <i className="inline-block h-0.5 w-3 rounded" style={{ background: row.color ?? "transparent" }} />
          <span className="font-medium tabular-nums">{row.value}</span>
          <span className="text-muted-foreground">{row.label}</span>
        </p>
      ))}
      {note ? <p className="mt-1 text-muted-foreground">{note}</p> : null}
    </div>
  );
}

type TipProps<T> = { active?: boolean; payload?: readonly { payload?: T }[] };
const rowOf = <T,>(p: TipProps<T>) => (p.active ? p.payload?.[0]?.payload : undefined);

/** The dot that keeps beating on the newest figure. */
function Pulse({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g pointerEvents="none">
      <circle cx={x} cy={y} r={5} fill={color} className="chart-pulse" />
      <circle cx={x} cy={y} r={4} fill={color} stroke="var(--card)" strokeWidth={2} />
    </g>
  );
}

/** A target: a short line across its own bar, never as wide as the room each of the `count` bars has. */
function Dash({ cx, cy, value, count, color }: { cx?: number; cy?: number; value?: unknown; count: number; color: string }) {
  const plot = usePlotArea();
  if (cx == null || cy == null || value == null || !plot) return <g />;
  const half = Math.min(16, (0.42 * plot.width) / count);
  return <line x1={cx - half} x2={cx + half} y1={cy} y2={cy} stroke={color} strokeWidth={2} strokeLinecap="round" />;
}

// ---- sales by the hour ----

export type HourPoint = { label: string; today: number | null; last: number; target: number | null };

/** `live` is the label of the hour that is running: its bar carries the beating dot. */
export function HourChart({ rows, lastLabel, live }: { rows: HourPoint[]; lastLabel: string; live: string }) {
  const hasTarget = rows.some((row) => row.target != null);
  const tip = (p: TipProps<HourPoint>) => {
    const row = rowOf(p);
    if (!row) return null;
    return (
      <TipBox
        title={row.label}
        rows={[
          { color: INK, value: row.today == null ? "Not yet" : money(row.today), label: "Today" },
          { color: PALE, value: money(row.last), label: lastLabel },
          ...(row.target == null ? [] : [{ color: TARGET, value: money(row.target), label: "Target pace" }]),
        ]}
      />
    );
  };
  return (
    <>
      <Frame label="Sales by the hour against last week and the target pace" height={210}>
        <ComposedChart data={rows} margin={MARGIN} barGap={2} barCategoryGap="16%">
          <CartesianGrid vertical={false} stroke="var(--foreground)" strokeOpacity={0.1} />
          {/* every third hour, from 11 am: 15 labels do not fit a phone */}
          <XAxis dataKey="label" ticks={rows.filter((_, i) => i % 3 === 1).map((row) => row.label)} interval={0} {...AXIS} />
          <YAxis tickFormatter={short} width={40} {...AXIS} />
          <Tooltip content={tip} cursor={HAIRLINE} />
          <Bar dataKey="last" fill={PALE} radius={[4, 4, 0, 0]} maxBarSize={24} animationDuration={700} animationEasing="ease-out" />
          <Bar
            dataKey="today"
            fill={INK}
            maxBarSize={24}
            animationBegin={250}
            animationDuration={1000}
            animationEasing="ease-out"
            shape={(bar: BarShapeProps) => (
              <>
                <Rectangle {...bar} radius={[4, 4, 0, 0]} />
                {(bar.payload as HourPoint | undefined)?.label === live ? <Pulse x={bar.x + bar.width / 2} y={bar.y} color={TARGET} /> : null}
              </>
            )}
          />
          {hasTarget ? <Line dataKey="target" stroke="none" dot={<Dash count={rows.length} color={TARGET} />} activeDot={false} animationBegin={700} animationDuration={600} /> : null}
        </ComposedChart>
      </Frame>
      <Key items={[{ color: INK, label: "Today" }, { color: PALE, label: lastLabel }, ...(hasTarget ? [{ color: TARGET, label: "Target pace", line: true }] : [])]} />
    </>
  );
}

// ---- sales by day ----

export type DayPoint = { day: string; net: number; target: number | null; bills?: number };

const HIT = "var(--color-emerald-600)";
const NEAR = "var(--color-amber-500)";
const MISS = "var(--color-red-600)";

/** `graded` colours each bar by how it did against its own target; without it every bar is the same. */
export function DayChart({ days, label = "Sales by day against the day's target", graded, height = 220 }: { days: DayPoint[]; label?: string; graded?: boolean; height?: number }) {
  if (!days.length) return null;
  const hasTarget = days.some((row) => row.target);
  const mark = graded ? "var(--foreground)" : TARGET;
  const colorOf = (row?: DayPoint) => (!graded || !row?.target ? INK : row.net >= row.target ? HIT : row.net >= 0.85 * row.target ? NEAR : MISS);
  const tip = (p: TipProps<DayPoint>) => {
    const row = rowOf(p);
    if (!row) return null;
    return (
      <TipBox
        title={dayText(row.day)}
        rows={[{ color: colorOf(row), value: money(row.net), label: "Sales" }, ...(row.target ? [{ color: mark, value: money(row.target), label: `Target, ${Math.round((100 * row.net) / row.target)}% reached` }] : [])]}
        note={row.bills == null ? null : `${pkr.format(row.bills)} bills`}
      />
    );
  };
  return (
    <>
      <Frame label={label} height={height}>
        <ComposedChart data={days} margin={MARGIN} barCategoryGap="18%">
          <CartesianGrid vertical={false} stroke="var(--foreground)" strokeOpacity={0.1} />
          <XAxis dataKey="day" tickFormatter={(day: string) => String(Number(day.slice(8, 10)))} interval={Math.max(0, Math.ceil(days.length / 8) - 1)} {...AXIS} />
          <YAxis tickFormatter={short} width={40} {...AXIS} />
          <Tooltip content={tip} cursor={HAIRLINE} />
          <Bar
            dataKey="net"
            maxBarSize={24}
            animationDuration={1000}
            animationEasing="ease-out"
            shape={(bar: BarShapeProps) => <Rectangle {...bar} fill={colorOf(bar.payload as DayPoint | undefined)} radius={[4, 4, 0, 0]} />}
          />
          {hasTarget ? <Line dataKey={(row: DayPoint) => row.target || null} stroke="none" dot={<Dash count={days.length} color={mark} />} activeDot={false} animationBegin={600} animationDuration={600} /> : null}
        </ComposedChart>
      </Frame>
      {hasTarget ? (
        <Key
          items={[
            ...(graded ? [{ color: HIT, label: "Target reached" }, { color: NEAR, label: "Within 15%" }, { color: MISS, label: "Below" }] : [{ color: INK, label: "Sales" }]),
            { color: mark, label: "Day's target", line: true },
          ]}
        />
      ) : null}
    </>
  );
}

// ---- profit per Rs 1 of ads ----

const ROLLING = "var(--color-amber-600)";
const DAILY = "var(--muted-foreground)";
const SPEND = "var(--color-sky-600)";
const times = (value: number) => `${value.toFixed(2)}×`;

/** Two graphs over the same days, one scale each: the profit lines, and the ad spend under them. Pointing at one marks both. */
export function PoasTrendChart({ series, floor, breakeven }: { series: PoasPoint[]; floor: number | null; breakeven: number | null }) {
  if (!series.length) return null;
  const last = series.findLastIndex((row) => row.delivered_poas_7d != null);
  const top = Math.max(1, floor ?? 0, breakeven ?? 0, ...series.flatMap((row) => [row.delivered_poas ?? 0, row.delivered_poas_7d ?? 0]));
  // steps of 0.5, or of a whole number when the profit is high, so the axis reads in round figures
  const high = top * 1.1;
  const step = high <= 2.5 ? 0.5 : Math.ceil(high / 5);
  const ticks = Array.from({ length: Math.ceil(high / step) + 1 }, (_, i) => i * step);
  const x = <XAxis dataKey="date" tickFormatter={(day: string) => day.slice(5)} interval="preserveStartEnd" minTickGap={24} {...AXIS} />;
  const grid = <CartesianGrid vertical={false} stroke="var(--foreground)" strokeOpacity={0.1} />;
  const tip = (p: TipProps<PoasPoint>) => {
    const row = rowOf(p);
    if (!row) return null;
    return (
      <TipBox
        title={dayText(row.date)}
        rows={[
          { color: ROLLING, value: row.delivered_poas_7d == null ? "—" : times(row.delivered_poas_7d), label: "7-day rolling" },
          { color: DAILY, value: row.delivered_poas == null ? "—" : times(row.delivered_poas), label: "That day" },
        ]}
      />
    );
  };
  const spendTip = (p: TipProps<PoasPoint>) => {
    const row = rowOf(p);
    return row ? <TipBox title={dayText(row.date)} rows={[{ color: SPEND, value: money(row.spend), label: "Ad spend" }]} /> : null;
  };
  const mark = (value: number | null, name: string, above: boolean) =>
    value == null ? null : (
      <ReferenceLine
        y={value}
        stroke="var(--muted-foreground)"
        strokeWidth={1.5}
        strokeDasharray="6 4"
        label={{ value: `${name} ${times(value)}`, position: above ? "insideBottomLeft" : "insideTopLeft", fill: "var(--muted-foreground)", fontSize: 11 }}
      />
    );
  const floorAbove = (floor ?? 0) >= (breakeven ?? 0);
  return (
    <div>
      <Frame label="Profit per Rs 1 of ads over the last 14 days" height={210}>
        <LineChart data={series} margin={MARGIN} syncId="poas-trend">
          {grid}
          {x}
          <YAxis domain={[0, ticks[ticks.length - 1]]} ticks={ticks} tickFormatter={(v: number) => `${v.toFixed(1)}×`} width={40} {...AXIS} />
          <Tooltip content={tip} cursor={HAIRLINE} />
          {mark(floor, "Target", floorAbove)}
          {mark(breakeven, "Break-even", !floorAbove)}
          <Line dataKey="delivered_poas" stroke={DAILY} strokeWidth={1.5} strokeOpacity={0.7} dot={false} animationDuration={1200} animationEasing="ease-out" />
          <Line
            dataKey="delivered_poas_7d"
            stroke={ROLLING}
            strokeWidth={2}
            strokeLinecap="round"
            animationBegin={250}
            animationDuration={1500}
            animationEasing="ease-out"
            dot={({ key, cx, cy, index }: DotItemDotProps) => (index === last && cx != null && cy != null ? <Pulse key={key} x={cx} y={cy} color={ROLLING} /> : <g key={key} />)}
          />
        </LineChart>
      </Frame>
      <Key items={[{ color: ROLLING, label: "7-day rolling", line: true }, { color: DAILY, label: "Each day", line: true }]} />
      <p className="mt-4 text-xs text-muted-foreground">Ad spend a day</p>
      <Frame label="Ad spend over the last 14 days" height={110}>
        <BarChart data={series} margin={MARGIN} syncId="poas-trend">
          {grid}
          {x}
          <YAxis tickFormatter={short} tickCount={3} width={40} {...AXIS} />
          <Tooltip content={spendTip} cursor={BAND} />
          <Bar dataKey="spend" fill={SPEND} radius={[4, 4, 0, 0]} maxBarSize={24} animationBegin={400} animationDuration={1000} animationEasing="ease-out" />
        </BarChart>
      </Frame>
    </div>
  );
}

// ---- workforce: attendance by day, and work finished by month ----

export type AttendancePoint = { day: string; onTime: number; late: number; notSeen: number; leave: number };

/** One stacked bar a day: who was on time, late, not seen, and on leave. */
export function AttendanceChart({ days, height = 220 }: { days: AttendancePoint[]; height?: number }) {
  if (!days.length) return null;
  const LEAVE = "var(--color-sky-600)";
  const parts: { key: keyof Omit<AttendancePoint, "day">; color: string; label: string }[] = [
    { key: "onTime", color: HIT, label: "On time" },
    { key: "late", color: NEAR, label: "Late" },
    { key: "notSeen", color: MISS, label: "Not seen" },
    { key: "leave", color: LEAVE, label: "On leave" },
  ];
  const tip = (p: TipProps<AttendancePoint>) => {
    const row = rowOf(p);
    if (!row) return null;
    return <TipBox title={dayText(row.day)} rows={parts.map((part) => ({ color: part.color, value: pkr.format(row[part.key]), label: part.label }))} />;
  };
  return (
    <>
      <Frame label="People on time, late, not seen and on leave, by day" height={height}>
        <BarChart data={days} margin={MARGIN} barCategoryGap="18%">
          <CartesianGrid vertical={false} stroke="var(--foreground)" strokeOpacity={0.1} />
          <XAxis dataKey="day" tickFormatter={(day: string) => String(Number(day.slice(8, 10)))} interval={Math.max(0, Math.ceil(days.length / 8) - 1)} {...AXIS} />
          <YAxis allowDecimals={false} width={32} {...AXIS} />
          <Tooltip content={tip} cursor={BAND} />
          {parts.map((part, i) => (
            // a hair of the card's colour between the parts, so two colours never touch
            <Bar key={part.key} dataKey={part.key} stackId="day" fill={part.color} stroke="var(--card)" strokeWidth={1} maxBarSize={24} radius={i === parts.length - 1 ? [4, 4, 0, 0] : 0} animationDuration={800} animationEasing="ease-out" />
          ))}
        </BarChart>
      </Frame>
      <Key items={parts.map((part) => ({ color: part.color, label: part.label }))} />
    </>
  );
}

export type WorkPoint = { month: string; assigned: number; completed: number };

const monthShort = (ym: string) => new Date(ym + "-15T12:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
const monthLong = (ym: string) => new Date(ym + "-15T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** Two bars a month: the tasks that fell due in it, and how many of them are finished. */
export function WorkChart({ months, height = 200 }: { months: WorkPoint[]; height?: number }) {
  if (!months.some((m) => m.assigned)) return null;
  const tip = (p: TipProps<WorkPoint>) => {
    const row = rowOf(p);
    if (!row) return null;
    return (
      <TipBox
        title={monthLong(row.month)}
        rows={[{ color: PALE, value: pkr.format(row.assigned), label: "Tasks" }, { color: INK, value: pkr.format(row.completed), label: "Finished" }]}
        note={row.assigned ? `${Math.round((100 * row.completed) / row.assigned)}% finished` : null}
      />
    );
  };
  return (
    <>
      <Frame label="Tasks and finished tasks, by month" height={height}>
        <BarChart data={months} margin={MARGIN} barGap={2} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke="var(--foreground)" strokeOpacity={0.1} />
          <XAxis dataKey="month" tickFormatter={monthShort} interval={0} {...AXIS} />
          <YAxis allowDecimals={false} width={32} {...AXIS} />
          <Tooltip content={tip} cursor={BAND} />
          <Bar dataKey="assigned" fill={PALE} radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={700} animationEasing="ease-out" />
          <Bar dataKey="completed" fill={INK} radius={[4, 4, 0, 0]} maxBarSize={28} animationBegin={250} animationDuration={900} animationEasing="ease-out" />
        </BarChart>
      </Frame>
      <Key items={[{ color: PALE, label: "Tasks due in the month" }, { color: INK, label: "Finished" }]} />
    </>
  );
}
