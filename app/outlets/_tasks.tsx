// "Daily tasks score" on My Outlet: one shop's dashboard tasks done on time, day by day (same scoring as
// Retail > Daily ops, which shows every shop). This week and this month are always for those dates; the table follows
// the period picked.

import { Info } from "@/components/info";
import { OPS_CHECKS, OPS_LABEL, OPS_MAX_DAYS, OPS_PERIODS } from "@/lib/constants";
import type { OpsDay, OutletsQuery, RetailOpsMark } from "@/lib/types";
import { LinkTabs } from "@/components/link-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getRetailOps, readOpsRange } from "@/lib/live/retail-ops";
import { addDays, pktToday } from "@/lib/services/dates";

const dayLabel = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function tone(pct: number | null) {
  if (pct == null) return "text-muted-foreground";
  if (pct >= 85) return "text-emerald-700";
  if (pct >= 60) return "text-amber-700";
  return "text-red-700";
}

const badge = (pct: number | null) =>
  pct == null ? "text-muted-foreground" : pct >= 85 ? "bg-emerald-50 text-emerald-700" : pct >= 60 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700";

function Mark({ m }: { m: RetailOpsMark }) {
  const title = m.st === "pass" ? `Done${m.at ? ` at ${m.at}` : ""}` : m.st === "late" ? `Done late${m.at ? ` (${m.at})` : ""}` : m.st === "fail" ? m.note || "Not done" : m.st === "pending" ? "Not due yet" : "Nothing due that day";
  const [sign, cls] =
    m.st === "pass" ? ["✓", "text-emerald-700"] : m.st === "late" ? ["◐", "text-amber-700"] : m.st === "fail" ? ["✗", "text-red-700"] : m.st === "pending" ? ["…", "text-muted-foreground"] : ["·", "text-muted-foreground"];
  return <span title={title} className={cls}>{sign}</span>;
}

/** Score over some days: on time 1, late ½, missed 0, of the tasks due. */
function scoreOf(days: OpsDay[]) {
  let got = 0;
  let due = 0;
  for (const d of days) {
    got += d.score.got;
    due += d.score.due;
  }
  return due ? Math.round((got / due) * 100) : null;
}

export async function TasksScore({ code, q }: { code: string; q: OutletsQuery }) {
  const range = readOpsRange({ period: q.tp, from: q.tfrom, to: q.tto });
  const today = pktToday();
  const weekStart = addDays(today, -((new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7));
  const monthStart = today.slice(0, 8) + "01";
  const keep = { shop: code, e: q.e, page: q.page, stock: q.stock };
  const link = (extra: Record<string, string>) => `/outlets?${new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as [string, string][]).toString()}#tasks`;
  const current = q.tfrom || q.tto ? "" : OPS_PERIODS.find((p) => p.id === (q.tp || "14"))?.id ?? "14";

  // one read covers the period picked and this week and month
  let shop = null;
  let error = range.error;
  if (!error) {
    const from = [range.from, weekStart, monthStart].sort()[0];
    const to = range.to > today ? range.to : today;
    try {
      const data = await getRetailOps(from, to, true);
      shop = data.shops.find((s) => s.code === code) || null;
      if (!shop) error = "This shop is not in the task score.";
    } catch {
      error = "The task score could not be read just now. Reload to try again.";
    }
  }
  const days = shop ? shop.days.filter((d) => d.date >= range.from && d.date <= range.to).reverse() : [];
  const week = shop ? scoreOf(shop.days.filter((d) => d.date >= weekStart && d.date <= today)) : null;
  const month = shop ? scoreOf(shop.days.filter((d) => d.date >= monthStart && d.date <= today)) : null;
  const todayRow = shop?.days.find((d) => d.date === today);
  const toDo = todayRow ? OPS_CHECKS.filter((k) => todayRow.checks[k].st === "pending" || todayRow.checks[k].st === "fail").map((k) => OPS_LABEL[k]) : [];

  return (
    <section id="tasks" className="mt-8 scroll-mt-4">
      <h2 className="text-lg font-semibold">Daily tasks score{" "}<Info>Your shop&apos;s dashboard tasks done on time: walk, stock count, sales report, deposit, card settlement, expenses, till rewards.</Info></h2>

      <Card className="mt-3">
        <CardContent>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">Period</span>
            <LinkTabs
              label="Period"
              className="mt-0"
              items={OPS_PERIODS.map((p) => ({ href: link(p.id === "14" ? {} : { tp: p.id }), label: p.label, current: current === p.id }))}
            />
            <form action="/outlets#tasks" className="flex flex-wrap items-center gap-2">
              {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
              <Label className="leading-normal font-normal">From <Input type="date" name="tfrom" defaultValue={range.from} max={today} className="w-auto" /></Label>
              <Label className="leading-normal font-normal">to <Input type="date" name="tto" defaultValue={range.to} max={today} className="w-auto" /></Label>
              <Button type="submit" variant="outline" size="sm">Show</Button>
            </form>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{error ? <span className="text-amber-700">{error}</span> : <>Showing {dayLabel(range.from)} – {dayLabel(range.to)} · up to {OPS_MAX_DAYS} days at a time.</>}</p>
        </CardContent>
      </Card>

      {shop ? (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">This week</p>
                <p className={`mt-1 text-2xl font-semibold ${tone(week)}`}>{week == null ? "—" : `${week}%`}</p>
                <p className="text-xs text-muted-foreground">since Monday</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">This month</p>
                <p className={`mt-1 text-2xl font-semibold ${tone(month)}`}>{month == null ? "—" : `${month}%`}</p>
                <p className="text-xs text-muted-foreground">target 100%</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Still to do today</p>
                <p className="mt-1 text-lg font-semibold">{toDo.length ? toDo.join(", ") : "Nothing left today"}</p>
              </CardContent>
            </Card>
          </div>

          <Card className="mt-3 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Day</TableHead>
                    {OPS_CHECKS.map((k) => <TableHead key={k} className="text-center">{OPS_LABEL[k]}</TableHead>)}
                    <TableHead className="text-center">Score</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {days.map((d) => (
                    <TableRow key={d.date}>
                      <TableCell className="whitespace-nowrap">{dayLabel(d.date)}</TableCell>
                      {OPS_CHECKS.map((k) => <TableCell key={k} className="text-center"><Mark m={d.checks[k]} /></TableCell>)}
                      <TableCell className="text-center">
                        {d.score.pct == null ? <span className="text-muted-foreground">—</span> : <Badge className={`font-semibold ${badge(d.score.pct)}`}>{d.score.pct}%</Badge>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <p className="mt-2 text-xs text-muted-foreground">
            ✓ on time · ◐ late (half) · ✗ missed · … not due yet · · not due that day. Walk by 14:00 (Fri 17:00; 13:00 before 28 Dec 2026); stock count by 16:00 Mon–Thu, 20:00 Fri; sales report, card settlement, expenses and rewards judged the next day; deposit two days on. Hover a mark for the time or the reason.
          </p>
        </>
      ) : null}
    </section>
  );
}
