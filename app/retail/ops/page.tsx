import { OPS_CHECKS, OPS_LABEL, OPS_MAX_DAYS, OPS_PERIODS } from "@/lib/constants";
import type { OpsCheck, OpsShop } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getRetailOps, quickOps, readOpsRange } from "@/lib/live/retail-ops";
import { pktToday } from "@/lib/services/dates";
import { shopByCode } from "@/lib/shops";
import { retailShop } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

function dayLabel(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

function dayHead(iso: string) {
  const date = new Date(iso + "T00:00:00Z");
  return { day: date.getUTCDate(), dow: date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }).slice(0, 2) };
}

function tone(pct: number | null) {
  if (pct == null) return "text-muted-foreground";
  if (pct >= 85) return "text-emerald-700";
  if (pct >= 60) return "text-amber-700";
  return "text-red-700";
}

function pct(value: number | null) {
  return value == null ? "—" : `${value}%`;
}

function mark(status: string) {
  if (status === "pass") return <span className="text-emerald-700">✓</span>;
  if (status === "late") return <span className="text-amber-700">◐</span>;
  if (status === "fail") return <span className="text-red-700">✗</span>;
  if (status === "pending") return <span className="text-muted-foreground">…</span>;
  return <span className="text-muted-foreground">·</span>;
}

function words(status: string, at: string, note: string) {
  if (status === "pass") return "Done" + (at ? ` at ${at}` : "");
  if (status === "late") return "Done late" + (at ? ` (${at})` : "");
  if (status === "fail") return note || "Not done";
  if (status === "pending") return "Not due yet";
  return "Nothing due that day";
}

export default async function RetailOpsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string; shop?: string; day?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  const range = readOpsRange(q);
  const data = range.error ? null : await getRetailOps(range.from, range.to, range.custom);
  const today = data?.today || pktToday();
  const { code: shop, shops: visibleShops, seesAll } = await retailShop(email, q.shop);
  const picked = data?.shops.find((row) => row.code === shop) || null;
  const day = picked?.days.find((row) => row.date === q.day) || null;
  const metric = data?.custom ? "range" : "week";
  const ranked = data ? [...data.shops].sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1)) : [];
  const best = ranked[0];
  const worst = ranked[ranked.length - 1];
  const currentPeriod = OPS_PERIODS.find((item) => {
    const [from, to] = quickOps(today, item.id);
    return from === range.from && to === range.to;
  })?.id;
  const href = (next: { period?: string; shop?: string; day?: string }) => {
    const params = new URLSearchParams();
    if (q.from || q.to) {
      if (range.from) params.set("from", range.from);
      if (range.to) params.set("to", range.to);
    } else if ((next.period || q.period) && (next.period || q.period) !== "14") params.set("period", next.period || q.period || "");
    else if (next.period && next.period !== "14") params.set("period", next.period);
    if (next.shop) params.set("shop", next.shop);
    if (next.day) params.set("day", next.day);
    const text = params.toString();
    return text ? `/retail/ops?${text}` : "/retail/ops";
  };

  return (
    <Shell title="Daily ops" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu
          label="Period"
          items={OPS_PERIODS.map((item) => ({ href: item.id === "14" ? "/retail/ops" : `/retail/ops?period=${item.id}`, label: item.label, current: item.id === (currentPeriod || "14") && !q.from }))}
        />
        <form action="/retail/ops" className="flex flex-wrap items-center gap-2 text-sm">
          <Label className="leading-normal font-normal">From <Input type="date" name="from" defaultValue={range.from} max={today} className="w-auto" /></Label>
          <Label className="leading-normal font-normal">to <Input type="date" name="to" defaultValue={range.to} max={today} className="w-auto" /></Label>
          <Button type="submit" variant="outline" size="sm">Show</Button>
        </form>
      </div>
      <ReadMore
        text={`On time scores 1, late scores half, and a miss scores 0. The walk is due by 14:00 (Friday 17:00; 13:00 before 28 Dec 2026). The stock count is due by 16:00, Monday to Thursday, and 20:00 on Friday. The sales report, card settlement, expenses, and till-reward record are judged the next day. The deposit is judged two days on. Up to ${OPS_MAX_DAYS} days at a time.`}
        lines={3}
        className="mt-3 text-sm text-muted-foreground"
      />
      {range.error ? <p className="mt-4 text-sm text-amber-700">{range.error}</p> : null}
      {data && data.feedTo && data.feedTo < data.to ? <p className="mt-3 text-sm text-amber-700">The till feed runs to {dayLabel(data.feedTo)}, so cash tasks after that are not judged.</p> : null}

      {data ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {data.custom ? (
              <Card>
                <CardContent>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">All shops · selected period</p>
                  <p className={`mt-1 text-2xl font-semibold ${tone(data.network.range)}`}>{pct(data.network.range)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{dayLabel(data.from)} – {dayLabel(data.to)}</p>
                </CardContent>
              </Card>
            ) : (
              <>
                <Card>
                  <CardContent>
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">All shops · this week</p>
                    <p className={`mt-1 text-2xl font-semibold ${tone(data.network.week)}`}>{pct(data.network.week)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Since Monday {dayLabel(data.weekStart)}</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent>
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">All shops · this month</p>
                    <p className={`mt-1 text-2xl font-semibold ${tone(data.network.month)}`}>{pct(data.network.month)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Tasks done on time</p>
                  </CardContent>
                </Card>
              </>
            )}
            {best ? (
              <Card>
                <CardContent>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Best {data.custom ? "in the period" : "this week"}</p>
                  <p className="mt-1 text-lg font-semibold">{best.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{pct(best[metric])}</p>
                </CardContent>
              </Card>
            ) : null}
            {worst && worst.code !== best?.code ? (
              <Card>
                <CardContent>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Needs a call</p>
                  <p className="mt-1 text-lg font-semibold">{worst.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{pct(worst[metric])} {data.custom ? "in the period" : "this week"}</p>
                </CardContent>
              </Card>
            ) : null}
          </div>

          <h2 className="mt-8 text-sm font-medium">Daily task score by shop</h2>
          <p className="mt-1 text-sm text-muted-foreground">Open a day to see what was missed.</p>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  {data.custom ? <TableHead className="text-right">Period</TableHead> : <><TableHead className="text-right">Week</TableHead><TableHead className="text-right">Month</TableHead></>}
                  {data.shops[0]?.days.map((dayRow) => {
                    const head = dayHead(dayRow.date);
                    return <TableHead key={dayRow.date} className="text-center">{head.day}<div className="text-[10px] font-normal text-muted-foreground">{head.dow}</div></TableHead>;
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ranked.map((row) => (
                  <TableRow key={row.code}>
                    <TableCell className="font-medium">{row.name}</TableCell>
                    {data.custom ? <TableCell className={`text-right ${tone(row.range)}`}>{pct(row.range)}</TableCell> : <><TableCell className={`text-right ${tone(row.week)}`}>{pct(row.week)}</TableCell><TableCell className={`text-right ${tone(row.month)}`}>{pct(row.month)}</TableCell></>}
                    {row.days.map((dayRow) => {
                      const on = row.code === shop && dayRow.date === day?.date;
                      return (
                        <TableCell key={dayRow.date} className="text-center">
                          <Link href={href({ shop: row.code, day: dayRow.date })} className={on ? "inline-block min-w-9 rounded bg-primary px-1 py-0.5 text-primary-foreground" : `inline-block min-w-9 ${tone(dayRow.score.pct)}`}>
                            {dayRow.score.pct == null ? "·" : dayRow.score.pct}
                          </Link>
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {picked && day ? <DayDetail shop={picked} date={day.date} /> : null}

          <h2 className="mt-8 text-sm font-medium">By task, over the {data.shops[0]?.days.length || 0} days</h2>
          <p className="mt-1 text-sm text-muted-foreground">Which task each shop is not doing.</p>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  {OPS_CHECKS.map((key) => <TableHead key={key} className="text-right">{OPS_LABEL[key]}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ranked.map((row) => (
                  <TableRow key={row.code}>
                    <TableCell>{row.name}</TableCell>
                    {OPS_CHECKS.map((key) => <TableCell key={key} className={`text-right ${tone(row.byCheck[key])}`}>{pct(row.byCheck[key])}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">✓ on time · ◐ late, counted as half · ✗ missed · … not due yet · · nothing due that day.</p>
        </>
      ) : null}
    </Shell>
  );
}

function DayDetail({ shop, date }: { shop: OpsShop; date: string }) {
  const day = shop.days.find((row) => row.date === date);
  if (!day) return null;
  return (
    <Card className="mt-4">
      <CardContent className="text-base">
        <p className="font-medium">{shop.name} · {dayLabel(date)}</p>
        <p className="mt-1 text-sm text-muted-foreground">{pct(day.score.pct)} ({day.score.got} of {day.score.due})</p>
        <div className="mt-3 overflow-x-auto">
          <Table>
            <TableBody>
              {OPS_CHECKS.map((key: OpsCheck) => {
                const check = day.checks[key];
                return (
                  <TableRow key={key}>
                    <TableCell>{OPS_LABEL[key]}</TableCell>
                    <TableCell>{mark(check.st)}</TableCell>
                    <TableCell className="text-muted-foreground">{words(check.st, check.at || "", check.note || "")}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
