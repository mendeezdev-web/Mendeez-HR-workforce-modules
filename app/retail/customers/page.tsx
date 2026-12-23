import { Info } from "@/components/info";
import { CUSTOMER_LABEL, CUSTOMER_PERIODS } from "@/lib/constants";
import type { CustomerPerson, CustomerShop, RetailCustomers } from "@/lib/types";
import type { ReactNode } from "react";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { customerWindow, getRetailCustomers, readCustomerPeriod } from "@/lib/live/retail-customers";
import { shopByCode } from "@/lib/shops";
import { retailShop } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number) {
  return "Rs " + pkr.format(Math.round(value));
}

function pct(part: number, whole: number) {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function captureTone(rate: number) {
  return rate >= 60 ? "text-emerald-700" : rate >= 30 ? "text-amber-700" : "text-red-700";
}

function redeemTone(rate: number) {
  return rate >= 2 ? "text-red-700" : rate >= 1 ? "text-amber-700" : "text-emerald-700";
}

function returnTone(rate: number) {
  return rate >= 40 ? "text-emerald-700" : rate >= 25 ? "text-amber-700" : "text-red-700";
}

export default async function RetailCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; shop?: string; from?: string; to?: string; staff?: string; redeem?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  const period = readCustomerPeriod(q.period);
  const { code: asked, shops: visibleShops, seesAll } = await retailShop(email, q.shop);
  // "All shops" is the default for anyone with more than one shop: head office sees every shop together, an area or
  // regional manager their own shops together (as on Retail and Staff).
  const shop = !seesAll && visibleShops.length > 1 && !visibleShops.some((s) => s.code === q.shop) ? "" : asked;
  const own = seesAll ? null : new Set<string>(visibleShops.map((s) => s.code));
  const window = customerWindow(period, q.from, q.to);
  let error = "error" in window ? window.error : "";
  let data: RetailCustomers | null = null;
  if (!error && !dbConfigured()) error = "The database login is not set.";
  else if (!error && "from" in window) {
    try {
      data = await getRetailCustomers(window.from ?? "", window.end ?? "");
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer.";
    }
  }
  const href = (next: { period?: string; shop?: string }) => {
    const params = new URLSearchParams();
    const nextPeriod = next.period || period;
    const nextShop = next.shop !== undefined ? next.shop : shop;
    if (nextPeriod !== "30d") params.set("period", nextPeriod);
    if (nextPeriod === "custom") {
      if (q.from) params.set("from", q.from);
      if (q.to) params.set("to", q.to);
    }
    if (nextShop) params.set("shop", nextShop);
    const text = params.toString();
    return text ? `/retail/customers?${text}` : "/retail/customers";
  };
  const keepLoc = (loc: string) => (shop ? loc === shop : !own || own.has(loc));
  const view = data ? (shop || own ? { ...data, shops: data.shops.filter((row) => keepLoc(row.loc)), people: data.people.filter((row) => keepLoc(row.loc)) } : data) : null;

  return (
    <Shell title="Retail customers" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu label="Period" items={CUSTOMER_PERIODS.map((id) => ({ href: href({ period: id }), label: CUSTOMER_LABEL[id], current: id === period }))} />
        <NavMenu
          label="Shop"
          items={[
            ...(seesAll || visibleShops.length > 1 ? [{ href: href({ shop: "" }), label: seesAll ? "All shops" : `All shops (${visibleShops.length})`, current: !shop }] : []),
            ...visibleShops.map((row) => ({ href: href({ shop: row.code }), label: row.name, current: shop === row.code })),
          ]}
        />
      </div>
      {period === "custom" ? (
        <form action="/retail/customers" className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value="custom" />
          {shop ? <input type="hidden" name="shop" value={shop} /> : null}
          <Label className="leading-normal font-normal">
            From <Input type="date" name="from" defaultValue={q.from} className="w-auto" />
          </Label>
          <Label className="leading-normal font-normal">
            To <Input type="date" name="to" defaultValue={q.to} className="w-auto" />
          </Label>
          <Button type="submit" variant="outline">Apply</Button>
        </form>
      ) : null}
      {error ? (
        <Card className="mt-4">
          <CardContent>{error}</CardContent>
        </Card>
      ) : null}
      {view && "from" in window ? (
        <Board data={view} members={data?.members || 0} label={window.label ?? ""} period={period} shop={shop} from={q.from} to={q.to} staffPage={readPage(q.staff)} redeemPage={readPage(q.redeem)} />
      ) : null}
    </Shell>
  );
}

function Board({
  data,
  members,
  label,
  period,
  shop,
  from,
  to,
  staffPage,
  redeemPage,
}: {
  data: RetailCustomers;
  members: number;
  label: string;
  period: string;
  shop: string;
  from?: string;
  to?: string;
  staffPage: number;
  redeemPage: number;
}) {
  const bills = data.shops.reduce((sum, row) => sum + row.bills, 0);
  const captured = data.shops.reduce((sum, row) => sum + row.captured, 0);
  const sales = data.shops.reduce((sum, row) => sum + row.sales, 0);
  const redeem = data.shops.reduce((sum, row) => sum + row.redeem, 0);
  const redeemBills = data.shops.reduce((sum, row) => sum + row.redeemBills, 0);
  const fresh = data.shops.reduce((sum, row) => sum + row.fresh, 0);
  const returning = data.shops.reduce((sum, row) => sum + row.returning, 0);
  const walkin = Math.max(0, bills - fresh - returning);
  const capture = pct(captured, bills);
  const redeemRate = pct(redeem, sales);
  const returnRate = pct(returning, fresh + returning);
  const points = data.rupeesPerPoint > 0 ? Math.round(redeem / data.rupeesPerPoint) : 0;
  const named = pct(bills - walkin, bills);
  const people = slicePage(
    data.people.filter((row) => row.bills >= 1).sort((a, b) => pct(b.captured, b.bills) - pct(a.captured, a.bills) || b.bills - a.bills),
    staffPage,
  );
  const redeemers = data.people.filter((row) => row.redeem > 0).sort((a, b) => b.redeem - a.redeem);
  const redeemSlice = slicePage(redeemers, redeemPage);
  const redeemTotal = redeemers.reduce((sum, row) => sum + row.redeem, 0);
  const keep = { period: period === "30d" ? undefined : period, shop: shop || undefined, from: period === "custom" ? from : undefined, to: period === "custom" ? to : undefined };
  return (
    <>
      <ReadMore
        text={`${label}${data.from === data.to ? ` · ${data.from}` : ` · ${data.from} to ${data.to}`}. Sales include GST. Gift-card redemptions are out. Counts only. No customer name or number is listed.`}
        lines={2}
        className="mt-4 text-sm text-muted-foreground"
      />
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Customer capture" value={`${capture.toFixed(1)}%`} detail={`${num.format(captured)} of ${num.format(bills)} bills name a customer`} tone={captureTone(capture)} />
        <Stat label="Points redeemed" value={money(redeem)} detail={`${num.format(redeemBills)} bills · ${num.format(points)} points`} />
        <Stat label="Redemption rate" value={`${redeemRate.toFixed(1)}%`} detail={`${money(redeem)} of ${money(sales)} sales`} tone={redeemTone(redeemRate)} />
        <Stat label="Loyalty members" value={num.format(members)} detail="Enrolled with a mobile, all time. Not limited to this range." />
      </section>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Capture by shop{" "}<Info>Share of bills where the till recorded a real customer name. Placeholder names do not count.</Info></h2>
      <Sheet heads={["Shop", "Bills", "Captured", "Capture"]}>
        {data.shops.length ? data.shops.map((row) => <CaptureShop key={row.loc} row={row} />) : <Empty cols={4} text="No bills in this period." />}
      </Sheet>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">New and returning</h2>
      <ReadMore
        text={`Counted from the mobile number on the bill. New is that number’s first purchase. Returning has been seen before. A bill with no usable number is a walk-in. ${named.toFixed(0)}% of bills in this range had a number.`}
        lines={3}
        className="mt-1 text-sm text-muted-foreground"
      />
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="New customers" value={num.format(fresh)} detail="First purchase in this range" />
        <Stat label="Returning customers" value={num.format(returning)} detail="Bought here before" />
        <Stat label="Returning rate" value={`${returnRate.toFixed(1)}%`} detail="Of bills that had a number" tone={returnTone(returnRate)} />
        <Stat label="Walk-ins" value={num.format(walkin)} detail={`${bills ? Math.round((walkin / bills) * 100) : 0}% of bills gave no number`} />
      </section>
      <div className="mt-4">
        <Sheet heads={["Shop", "Bills", "New", "Returning", "Walk-in", "Returning %"]}>
          {data.shops.length ? data.shops.map((row) => <ReturnShop key={row.loc} row={row} />) : <Empty cols={6} text="No bills in this period." />}
        </Sheet>
      </div>
      <ReadMore text="Returning percent counts only bills that had a number. A shop that rarely takes a number will look quieter than it is." lines={2} className="mt-2 text-sm text-muted-foreground" />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Capture by salesperson</h2>
      <p className="mt-1 text-sm text-muted-foreground">Everyone with a sale in this range, best capture first.</p>
      <Sheet heads={["Person", "Shop", "Bills", "Captured", "Capture"]}>
        {people.rows.length ? people.rows.map((row) => <CapturePerson key={row.code + row.loc} row={row} />) : <Empty cols={5} text="No salesperson sales in this range." />}
      </Sheet>
      <Pager {...people} href={(n) => pageHref("/retail/customers", { ...keep, redeem: redeemPage > 1 ? String(redeemPage) : undefined }, n, "staff")} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Redemption by shop</h2>
      <p className="mt-1 text-sm text-muted-foreground">Points taken off the bill. Two percent of sales or more is the flag.</p>
      <Sheet heads={["Shop", "Bills", "Redeemed", "Of sales"]}>
        {data.shops.filter((row) => row.redeem > 0).length ? data.shops.filter((row) => row.redeem > 0).sort((a, b) => b.redeem - a.redeem).map((row) => <RedeemShop key={row.loc} row={row} />) : <Empty cols={4} text="No redemptions in this range." />}
      </Sheet>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Redemption by salesperson</h2>
      <ReadMore text="One person taking 40% or more of the points redeemed in this range is the flag. 25% is a watch." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <Sheet heads={["Person", "Shop", "Bills", "Redeemed", "Share"]}>
        {redeemSlice.rows.length ? redeemSlice.rows.map((row) => <RedeemPerson key={row.code + row.loc} row={row} total={redeemTotal} />) : <Empty cols={5} text="No redemptions in this range." />}
      </Sheet>
      <Pager {...redeemSlice} href={(n) => pageHref("/retail/customers", { ...keep, staff: staffPage > 1 ? String(staffPage) : undefined }, n, "redeem")} />
    </>
  );
}

function CaptureShop({ row }: { row: CustomerShop }) {
  const rate = pct(row.captured, row.bills);
  return (
    <TableRow>
      <TableCell>{row.name}</TableCell>
      <TableCell className="text-right">{num.format(row.bills)}</TableCell>
      <TableCell className="text-right">{num.format(row.captured)}</TableCell>
      <TableCell className={`text-right ${captureTone(rate)}`}>{rate.toFixed(1)}%</TableCell>
    </TableRow>
  );
}

function ReturnShop({ row }: { row: CustomerShop }) {
  const walkin = Math.max(0, row.bills - row.fresh - row.returning);
  const rate = pct(row.returning, row.fresh + row.returning);
  return (
    <TableRow>
      <TableCell>{row.name}</TableCell>
      <TableCell className="text-right">{num.format(row.bills)}</TableCell>
      <TableCell className="text-right">{num.format(row.fresh)}</TableCell>
      <TableCell className="text-right">{num.format(row.returning)}</TableCell>
      <TableCell className="text-right">{num.format(walkin)}</TableCell>
      <TableCell className={`text-right ${returnTone(rate)}`}>{rate.toFixed(1)}%</TableCell>
    </TableRow>
  );
}

function CapturePerson({ row }: { row: CustomerPerson }) {
  const rate = pct(row.captured, row.bills);
  return (
    <TableRow>
      <TableCell>
        {row.name}
        <div className="text-xs text-muted-foreground">#{row.code}</div>
      </TableCell>
      <TableCell>{row.shop}</TableCell>
      <TableCell className="text-right">{num.format(row.bills)}</TableCell>
      <TableCell className="text-right">{num.format(row.captured)}</TableCell>
      <TableCell className={`text-right ${captureTone(rate)}`}>{rate.toFixed(1)}%</TableCell>
    </TableRow>
  );
}

function RedeemShop({ row }: { row: CustomerShop }) {
  const rate = pct(row.redeem, row.sales);
  return (
    <TableRow>
      <TableCell>{row.name}</TableCell>
      <TableCell className="text-right">{num.format(row.redeemBills)}</TableCell>
      <TableCell className="text-right">{money(row.redeem)}</TableCell>
      <TableCell className={`text-right ${redeemTone(rate)}`}>{rate.toFixed(1)}%</TableCell>
    </TableRow>
  );
}

function RedeemPerson({ row, total }: { row: CustomerPerson; total: number }) {
  const share = pct(row.redeem, total);
  const tone = share >= 40 ? "text-red-700" : share >= 25 ? "text-amber-700" : "";
  return (
    <TableRow>
      <TableCell>
        {row.name}
        <div className="text-xs text-muted-foreground">#{row.code}</div>
      </TableCell>
      <TableCell>{row.shop}</TableCell>
      <TableCell className="text-right">{num.format(row.redeemBills)}</TableCell>
      <TableCell className="text-right">{money(row.redeem)}</TableCell>
      <TableCell className={`text-right ${tone}`}>{share.toFixed(0)}%</TableCell>
    </TableRow>
  );
}

function Stat({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <Card>
      <CardContent>
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`mt-1 text-lg font-medium ${tone || ""}`}>{value}</div>
        <div className="mt-1 text-sm text-muted-foreground">{detail}</div>
      </CardContent>
    </Card>
  );
}

function Sheet({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <Card className="mt-2 py-0">
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              {heads.map((head, index) => (
                <TableHead key={head + index} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>{children}</TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Empty({ cols, text }: { cols: number; text: string }) {
  return (
    <TableRow>
      <TableCell colSpan={cols} className="text-muted-foreground">{text}</TableCell>
    </TableRow>
  );
}
