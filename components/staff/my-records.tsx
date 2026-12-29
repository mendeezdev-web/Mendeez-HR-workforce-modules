// My profile, for one person's own records: check-ins by day, added phones, pay by payroll cycle, leave.
// Server components: the data is read by app/profile/page.tsx and passed in.
import type { AttendanceRow, StaffPasskey } from "@/lib/types";
import type { MyPay as MyPayRead } from "@/lib/live/my-pay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tiles, card } from "@/components/user-activity";
import { passkeyRemoveMineAction } from "@/lib/actions/staff";
import { cn } from "@/lib/utils";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? `Rs ${pkr.format(Math.round(n))}` : "–");
const num = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? pkr.format(n) : "–");

function hhmm(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });
}

function dayLabel(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function period(p: string) {
  const m = p.match(/^(\d{4})-(\d{2})/);
  if (!m) return p;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15)).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

export type DaySummary = { day: string; first: string | null; last: string | null; place: string; minutes: number; open: boolean };

/** One line per day: first check-in, last check-out, and the time between each in and the out that follows it. */
export function byDay(rows: AttendanceRow[]): DaySummary[] {
  const days = new Map<string, AttendanceRow[]>();
  for (const r of rows) days.set(r.day, [...(days.get(r.day) || []), r]);
  return [...days.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, list]) => {
      const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
      let minutes = 0;
      let inAt: string | null = null;
      for (const r of sorted) {
        if (r.kind === "in") inAt = r.at;
        else if (inAt) {
          minutes += (Date.parse(r.at) - Date.parse(inAt)) / 60_000;
          inAt = null;
        }
      }
      const ins = sorted.filter((r) => r.kind === "in");
      const outs = sorted.filter((r) => r.kind === "out");
      return {
        day,
        first: ins[0]?.at ?? null,
        last: outs.at(-1)?.at ?? null,
        place: [...new Set(sorted.map((r) => r.place_name || r.place))].join(", "),
        minutes: Math.round(minutes),
        open: inAt !== null,
      };
    });
}

export function hours(minutes: number) {
  if (!minutes) return "–";
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function MyAttendance({ rows, ready, title }: { rows: AttendanceRow[]; ready: boolean; title: string }) {
  const days = byDay(rows);
  return (
    <section className={cn(card, "p-4")}>
      <h2 className="text-sm font-medium">{title}</h2>
      {!ready ? (
        <p className="mt-2 text-sm text-muted-foreground">Check-ins are not recorded yet.</p>
      ) : !days.length ? (
        <p className="mt-2 text-sm text-muted-foreground">No check-ins yet.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            {days.length} day{days.length === 1 ? "" : "s"} checked in, {hours(days.reduce((s, d) => s + d.minutes, 0))} in all.
          </p>
          <Table className="mt-2">
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead>In</TableHead>
                <TableHead>Out</TableHead>
                <TableHead>Hours</TableHead>
                <TableHead>Where</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {days.map((d) => (
                <TableRow key={d.day}>
                  <TableCell>{dayLabel(d.day)}</TableCell>
                  <TableCell className="tabular-nums">{d.first ? hhmm(d.first) : "–"}</TableCell>
                  <TableCell className="tabular-nums">{d.open ? <Badge variant="secondary">In now</Badge> : d.last ? hhmm(d.last) : "–"}</TableCell>
                  <TableCell className="tabular-nums">{hours(d.minutes)}</TableCell>
                  <TableCell className="text-muted-foreground">{d.place}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </section>
  );
}

/** `signsIn`: this login also signs in with its keys, which needs no approval. */
export function PhoneKeys({ keys, signsIn }: { keys: StaffPasskey[]; signsIn: boolean }) {
  return (
    <section className={cn(card, "p-4")}>
      <h2 className="text-sm font-medium">Your phones</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        One phone checks you in, after HR approved it. Only the phone knows your fingerprint or face; the app never sees it.
        {signsIn ? " All of these also work as your second step when you sign in, approved or not." : ""}
      </p>
      {!keys.length ? (
        <p className="mt-3 text-sm text-muted-foreground">None yet.</p>
      ) : (
        <ul className="mt-3 grid gap-2 text-sm">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {k.device}{" "}
                <Badge variant={k.checkin === "ok" ? "default" : "outline"}>{k.checkin === "ok" ? "Checks you in" : k.checkin === "off" ? "Does not check in" : "Waiting for HR"}</Badge>
                <span className="block text-xs text-muted-foreground">
                  Added {new Date(k.added_at).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi" })}
                  {k.used_at ? ` · last used ${new Date(k.used_at).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi" })}` : ""}
                </span>
              </span>
              <form action={passkeyRemoveMineAction}>
                <input type="hidden" name="id" value={k.id} />
                <Button type="submit" variant="outline" size="sm">Remove</Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NotLinked({ pay, linked }: { pay: MyPayRead | null; linked: boolean }) {
  const text = !linked
    ? "HR has not linked your login to your employee record yet. Once they do, your pay and leave show here."
    : pay && !pay.ok
      ? pay.reason
      : "Your employee ID is not in the payroll cycles uploaded so far. Ask HR to check it.";
  return <p className={cn(card, "mt-4 p-4 text-sm text-muted-foreground")}>{text}</p>;
}

export function MyPay({ pay, linked }: { pay: MyPayRead | null; linked: boolean }) {
  if (!linked || !pay || !pay.ok || !pay.rows.length) return <NotLinked pay={pay} linked={linked} />;
  const { period: latest, e } = pay.rows[0];
  const deductions = (e.penalty || 0) + (e.loan || 0) + (e.advance || 0);
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        {period(latest)}, as uploaded by HR. {e.designation ? `${e.designation}, ` : ""}{e.branch || e.department}.
      </p>
      <Tiles
        items={[
          { label: "Net pay", value: rs(e.net), tone: "text-emerald-700 dark:text-emerald-400" },
          { label: "Gross", value: rs(e.gross) },
          { label: "Overtime", value: rs(e.ot_amount), note: e.ot_hours ? `${num(e.ot_hours)} hours` : undefined },
          { label: "Penalty", value: rs(e.penalty) },
          { label: "Loan", value: rs(e.loan) },
          { label: "Advance", value: rs(e.advance) },
        ]}
      />
      {deductions ? <p className="mt-2 text-xs text-muted-foreground">Deductions this cycle: {rs(deductions)}.</p> : null}
      <section className={cn(card, "mt-4 p-4")}>
        <h2 className="text-sm font-medium">Last {pay.rows.length} payroll cycle{pay.rows.length === 1 ? "" : "s"}</h2>
        <Table className="mt-2">
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Gross</TableHead>
              <TableHead className="text-right">Overtime</TableHead>
              <TableHead className="text-right">Penalty</TableHead>
              <TableHead className="text-right">Loan + advance</TableHead>
              <TableHead className="text-right">Net</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pay.rows.map(({ period: p, e: r }) => (
              <TableRow key={p}>
                <TableCell>{period(p)}</TableCell>
                <TableCell className="text-right tabular-nums">{rs(r.gross)}</TableCell>
                <TableCell className="text-right tabular-nums">{rs(r.ot_amount)}</TableCell>
                <TableCell className="text-right tabular-nums">{rs(r.penalty)}</TableCell>
                <TableCell className="text-right tabular-nums">{rs((r.loan || 0) + (r.advance || 0))}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{rs(r.net)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="mt-2 text-xs text-muted-foreground">Something looks wrong? Ask HR. Bank details are kept by HR only and are not shown here.</p>
      </section>
    </>
  );
}

export function MyLeave({ pay, linked, rows, ready }: { pay: MyPayRead | null; linked: boolean; rows: AttendanceRow[]; ready: boolean }) {
  const e = pay && pay.ok ? pay.rows[0]?.e : undefined;
  const latest = pay && pay.ok ? pay.rows[0]?.period : "";
  const days = byDay(rows);
  const month = (rows[0]?.day || "").slice(0, 7);
  const thisMonth = days.filter((d) => d.day.startsWith(month)).length;
  return (
    <>
      {!linked || !e ? (
        <NotLinked pay={pay} linked={linked} />
      ) : (
        <>
          <p className="mt-4 text-sm text-muted-foreground">From the {period(latest)} payroll, as uploaded by HR.</p>
          <Tiles
            items={[
              { label: "Leave left", value: e.leave_balance ?? "–", note: "days" },
              { label: "Leave for the year", value: e.leave_entitlement ?? "–", note: "days" },
              {
                label: "Leave used",
                value: e.leave_entitlement !== null && e.leave_balance !== null ? Math.max(0, e.leave_entitlement - e.leave_balance) : "–",
                note: "days",
              },
              { label: "Absent", value: e.absent_days, note: "days this cycle" },
              { label: "Late", value: e.att_days_late, note: "days this cycle" },
              { label: "Late in all", value: e.att_total_late_mins ? `${num(e.att_total_late_mins)} min` : "–" },
            ]}
          />
        </>
      )}
      <div className="mt-4">
        <MyAttendance rows={rows} ready={ready} title={`Check-ins this year${ready && month ? ` (${thisMonth} day${thisMonth === 1 ? "" : "s"} this month)` : ""}`} />
      </div>
    </>
  );
}
