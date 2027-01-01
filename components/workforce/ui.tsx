// The small pieces the Workforce screens share (server components). One place, so every screen of the section looks
// and reads the same: the figure tiles, the status pills, the person's initials, the headings and the empty states.
import Link from "next/link";
import { MEETING_STATUS_LABEL, TASK_PRIORITY_LABEL, TASK_STATUS_LABEL, WF_PAY_STATUS_LABEL } from "@/lib/constants";
import type { Task, WfDayState, WfMeetingStatus, WfPayStatus } from "@/lib/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { wfError, wfOk } from "@/lib/workforce/notices";
import { cn } from "@/lib/utils";

// ---- words for dates and times (Pakistan) ----

const TZ = "Asia/Karachi";
export const timeText = (iso: string | number | null | undefined) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "–");
export const dayText = (day: string) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "–");
export const longDayText = (day: string) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "–");
export const monthText = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const whenText = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–");
export const lengthText = (mins: number) => (mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}`);
const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
export const rs = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? `Rs ${pkr.format(Math.round(n))}` : "–");
export const count = (n: number) => pkr.format(n);
export const pct = (n: number | null | undefined) => (n == null ? "–" : `${n}%`);

// ---- tones ----

export type Tone = "good" | "warn" | "bad" | "info" | "muted" | "plain";

const PILL: Record<Tone, string> = {
  good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  bad: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  info: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  muted: "bg-muted text-muted-foreground",
  plain: "bg-transparent text-foreground ring-1 ring-foreground/15",
};

const TEXT: Record<Tone, string> = {
  good: "text-emerald-700 dark:text-emerald-400",
  warn: "text-amber-700 dark:text-amber-400",
  bad: "text-red-700 dark:text-red-400",
  info: "text-sky-700 dark:text-sky-400",
  muted: "text-muted-foreground",
  plain: "",
};

/** A status in words, with a dot of its colour: the colour is never the only thing that says it. */
export function Pill({ tone = "plain", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 w-fit shrink-0 items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap", PILL[tone], className)}>
      <i className="size-1.5 rounded-full bg-current opacity-70" aria-hidden />
      {children}
    </span>
  );
}

const DAY_STATE: Record<WfDayState, [string, Tone]> = {
  on_time: ["On time", "good"],
  late: ["Late", "warn"],
  waiting: ["Not seen yet", "info"],
  not_seen: ["Not seen", "bad"],
  upcoming: ["Shift not started", "muted"],
  leave: ["On leave", "info"],
  off: ["Day off", "muted"],
  holiday: ["Holiday", "muted"],
  no_shift: ["No shift set", "muted"],
};
export const dayStateText = (s: WfDayState) => DAY_STATE[s][0];
export function DayStatePill({ state, lateMins }: { state: WfDayState; lateMins?: number }) {
  return <Pill tone={DAY_STATE[state][1]}>{DAY_STATE[state][0]}{state === "late" && lateMins ? `, ${lengthText(lateMins)}` : ""}</Pill>;
}

const TASK_TONE: Record<Task["status"], Tone> = { todo: "muted", doing: "info", blocked: "warn", done: "good", cancelled: "plain" };
export function TaskStatusPill({ status, overdue }: { status: Task["status"]; overdue?: boolean }) {
  return overdue ? <Pill tone="bad">Overdue</Pill> : <Pill tone={TASK_TONE[status]}>{TASK_STATUS_LABEL[status]}</Pill>;
}

const PRIORITY_TONE: Record<Task["priority"], Tone> = { low: "muted", medium: "plain", high: "warn", urgent: "bad" };
export function PriorityPill({ priority }: { priority: Task["priority"] }) {
  return <Pill tone={PRIORITY_TONE[priority] || "plain"}>{TASK_PRIORITY_LABEL[priority] || priority}</Pill>;
}

const MEETING_TONE: Record<WfMeetingStatus, Tone> = { upcoming: "info", ongoing: "good", completed: "muted", cancelled: "bad" };
export function MeetingPill({ status }: { status: WfMeetingStatus }) {
  return <Pill tone={MEETING_TONE[status]}>{MEETING_STATUS_LABEL[status]}</Pill>;
}

const PAY_TONE: Record<WfPayStatus, Tone> = { pending: "muted", processing: "info", paid: "good" };
export function PayPill({ status }: { status: WfPayStatus }) {
  return <Pill tone={PAY_TONE[status]}>{WF_PAY_STATUS_LABEL[status]}</Pill>;
}

// ---- pieces ----

/** One figure. With `href` the whole tile is a link to the list behind the figure. */
export function Stat({ label, value, sub, tone = "plain", href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: Tone; href?: string }) {
  const body = (
    <CardContent>
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", TEXT[tone])}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </CardContent>
  );
  return href ? (
    <Link href={href} className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
      <Card size="sm" className="h-full transition-colors hover:bg-muted/50">{body}</Card>
    </Link>
  ) : (
    <Card size="sm" className="h-full">{body}</Card>
  );
}

export function StatGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn("grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6", className)}>{children}</section>;
}

/** A section heading, with room on the right for a link or a button. */
export function Heading({ children, action, className }: { children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mt-8 flex flex-wrap items-end justify-between gap-2", className)}>
      <h2 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">{children}</h2>
      {action ? <div className="text-sm">{action}</div> : null}
    </div>
  );
}

/** The card a table sits in. */
export function TableCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("mt-2 py-0", className)}>
      <CardContent className="px-0">{children}</CardContent>
    </Card>
  );
}

/** Where a list would be, when it has nothing in it. */
export function Empty({ title, children, className }: { title: string; children?: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("mt-2", className)}>
      <CardContent className="py-6 text-center">
        <p className="font-medium">{title}</p>
        {children ? <p className="mx-auto mt-1 max-w-prose text-sm text-muted-foreground">{children}</p> : null}
      </CardContent>
    </Card>
  );
}

/** A part of the section whose tables are not in the database yet: it says so, and what to run. */
export function NotSetUp({ what, className }: { what: string; className?: string }) {
  return (
    <Alert variant="warning" className={cn("mt-4", className)}>
      <AlertDescription className="text-inherit">
        {what} is not set up in the database yet. Run <code className="font-mono text-xs">supabase/migrations/0034_workforce.sql</code> once in the Supabase SQL editor; nothing is lost by opening this page before that.
      </AlertDescription>
    </Alert>
  );
}

/** The line above a screen after a save: green for ?ok=, amber for ?e=. Words the screen does not know show nothing. */
export function Notice({ e, ok, className }: { e?: string; ok?: string; className?: string }) {
  const bad = wfError(e);
  const good = wfOk(ok);
  if (!bad && !good) return null;
  return (
    <Alert variant={bad ? "warning" : "success"} role="status" className={cn("mb-4", className)}>
      <AlertDescription className="text-inherit">{bad || good}</AlertDescription>
    </Alert>
  );
}

/** A person's initials in a circle. The colour comes from the name, so a person keeps theirs on every screen. */
export function Avatar({ name, size = "md", className }: { name: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span
      aria-hidden
      className={cn("grid flex-none place-items-center rounded-full font-semibold text-foreground/80", size === "sm" ? "size-7 text-[11px]" : size === "lg" ? "size-16 text-xl" : "size-9 text-xs", className)}
      style={{ background: `oklch(0.92 0.04 ${hash})` }}
    >
      {initials}
    </span>
  );
}

/** A name with the initials before it and a quieter line under it, as the lists show a person. */
export function PersonCell({ name, sub, href }: { name: string; sub?: React.ReactNode; href?: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <Avatar name={name} size="sm" />
      <span className="min-w-0 leading-tight">
        {href ? <Link href={href} className="font-medium underline-offset-4 hover:underline">{name}</Link> : <span className="font-medium">{name}</span>}
        {sub ? <span className="block truncate text-xs text-muted-foreground">{sub}</span> : null}
      </span>
    </span>
  );
}

/** A bar that shows a share, with the figure in words beside it. */
export function Meter({ value, label, tone = "good" }: { value: number | null; label?: string; tone?: Tone }) {
  const width = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className={cn("block h-full rounded-full", tone === "bad" ? "bg-red-600" : tone === "warn" ? "bg-amber-500" : "bg-emerald-600")} style={{ width: `${width}%` }} />
      </span>
      <span className="text-sm tabular-nums">{label ?? pct(value)}</span>
    </span>
  );
}

/** The tone of a completion rate: green from 80%, amber from 50%, red under it. */
export const rateTone = (rate: number | null): Tone => (rate == null ? "muted" : rate >= 80 ? "good" : rate >= 50 ? "warn" : "bad");
