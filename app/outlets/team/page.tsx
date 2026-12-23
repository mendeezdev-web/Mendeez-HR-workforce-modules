import { TEAM_RANGES, TEAM_RANGE_LABEL } from "@/lib/constants";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { getOutletTeam, teamFirstDay, teamHref } from "@/lib/live/outlet-team";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number) {
  return "Rs " + pkr.format(Math.round(value));
}

function when(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function paceTone(value: number | null, pace: number) {
  if (value == null) return "";
  if (value >= pace) return "text-emerald-700";
  if (value >= pace * 0.6) return "text-amber-700";
  return "text-red-700";
}

function projectTone(value: number | null) {
  if (value == null) return "";
  if (value >= 100) return "text-emerald-700";
  if (value >= 75) return "text-amber-700";
  return "text-red-700";
}

export default async function OutletTeamPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; range?: string; from?: string; to?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletTeam(shop.code, raw);
  const rows = slicePage(data.rows, readPage(raw.page));
  const custom = data.range === "custom";
  const query = { shop: shop.code, range: data.range === "mtd" ? undefined : data.range, from: custom ? data.from : undefined, to: custom ? data.to : undefined };

  return (
    <Shell title="Team" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: teamHref(item.code, data.range, { from: data.from, to: data.to }), label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore
        text={`${shop.name}. Who sold in the selected dates. Sales are after returns. The month target, the achievement, and the month-end pace are the ${data.month || "saved"} board${data.basisTo ? `, full days through ${when(data.basisTo)}` : ""}. They do not change when the date range changes. Pace is ${data.pace}% of the month (${data.elapsed} of ${data.days} days). A seller at or above that pace is on track.${data.through ? ` Sales history runs through ${when(data.through)}.` : ""} Pay is not on this page.`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={data.error} lines={2} /></CardContent></Card> : null}
      <div className="mt-4">
        <NavMenu label="Dates" items={TEAM_RANGES.map((range) => ({ href: teamHref(shop.code, range, { from: data.from, to: data.to }), label: TEAM_RANGE_LABEL[range], current: data.range === range }))} />
      </div>
      {custom ? (
        <form action="/outlets/team" className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="shop" value={shop.code} />
          <input type="hidden" name="range" value="custom" />
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            From
            <Input type="date" name="from" defaultValue={data.from} min={teamFirstDay()} max={data.through || undefined} className="h-9 w-40" />
          </Label>
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            To
            <Input type="date" name="to" defaultValue={data.to} min={teamFirstDay()} max={data.through || undefined} className="h-9 w-40" />
          </Label>
          <Button type="submit" size="sm">Show</Button>
        </form>
      ) : null}
      <p className="mt-3 text-sm text-muted-foreground">{when(data.from)} – {when(data.to)}. {rows.total} salespeople. The first row is the highest sale in this range.</p>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Salesperson</TableHead>
              <TableHead className="text-right">Bills</TableHead>
              <TableHead className="text-right">Units</TableHead>
              <TableHead className="text-right">Sales</TableHead>
              <TableHead className="text-right">Avg bill</TableHead>
              <TableHead className="text-right">Capture</TableHead>
              <TableHead className="text-right">Target</TableHead>
              <TableHead className="text-right">Achieved</TableHead>
              <TableHead className="text-right">Month-end pace</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row, index) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{rows.page === 1 && index === 0 ? `${row.name} · top` : row.name}</TableCell>
                <TableCell className="text-right">{num.format(row.bills)}</TableCell>
                <TableCell className="text-right">{num.format(row.units)}</TableCell>
                <TableCell className="text-right">{money(row.sales)}</TableCell>
                <TableCell className="text-right">{row.bills ? money(row.average) : "—"}</TableCell>
                <TableCell className={`text-right ${row.capture != null && row.capture >= 40 ? "text-emerald-700" : row.capture != null && row.capture >= 20 ? "text-amber-700" : ""}`}>{row.capture == null ? "—" : `${row.capture}%`}</TableCell>
                <TableCell className="text-right">{row.target ? money(row.target) : "—"}</TableCell>
                <TableCell className={`text-right ${paceTone(row.achievement, data.pace)}`}>{row.achievement == null ? "—" : `${row.achievement}%`}</TableCell>
                <TableCell className={`text-right ${projectTone(row.projected)}`}>{row.projected == null ? "—" : `${row.projected}%`}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">No salesperson sales in this range.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/outlets/team", query, n)} />
    </Shell>
  );
}
