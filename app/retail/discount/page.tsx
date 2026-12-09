import { DISCOUNT_LABEL, DISCOUNT_PERIODS, SHOPS } from "@/lib/constants";
import type { DiscountShop, DiscountType, RetailDiscount, TypeStatus } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { discountWindow, focusDiscount, getRetailDiscount, readDiscountPeriod } from "@/lib/live/retail-discount";
import { shopByCode } from "@/lib/shops";
import { retailShop } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number) {
  return "Rs " + pkr.format(Math.round(value));
}

function tillOf(discount: number, barcode: number) {
  return Math.max(0, discount - barcode);
}

const STATUS: Record<TypeStatus, { word: string; className: string }> = {
  approved: { word: "Approved", className: "text-emerald-700" },
  markdown: { word: "Price tag", className: "text-muted-foreground" },
  review: { word: "Review", className: "text-amber-700" },
  flag: { word: "Not approved", className: "text-red-700" },
};

export default async function RetailDiscountPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; shop?: string; from?: string; to?: string; page?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  const period = readDiscountPeriod(q.period);
  const { code: shop, shops: visibleShops, seesAll } = await retailShop(email, q.shop);
  const window = discountWindow(period, q.from, q.to);
  let error = "error" in window ? window.error : "";
  let data: RetailDiscount | null = null;
  if (!error && !dbConfigured()) error = "The database login is not set.";
  else if (!error && "from" in window) {
    try {
      const loaded = await getRetailDiscount(window.from ?? "", window.end ?? "");
      data = shop ? focusDiscount(loaded, shop) : loaded;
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
    return text ? `/retail/discount?${text}` : "/retail/discount";
  };

  return (
    <Shell title="Retail discount" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu label="Period" items={DISCOUNT_PERIODS.map((id) => ({ href: href({ period: id }), label: DISCOUNT_LABEL[id], current: id === period }))} />
        <NavMenu
          label="Shop"
          items={[
            ...(seesAll ? [{ href: href({ shop: "" }), label: "All shops", current: !shop }] : []),
            ...visibleShops.map((row) => ({ href: href({ shop: row.code }), label: row.name, current: shop === row.code })),
          ]}
        />
      </div>
      {period === "custom" ? (
        <form action="/retail/discount" className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value="custom" />
          {shop ? <input type="hidden" name="shop" value={shop} /> : null}
          <label className="text-sm">
            From <input type="date" name="from" defaultValue={q.from} className="ml-1 rounded-md border bg-background px-2 py-1" />
          </label>
          <label className="text-sm">
            To <input type="date" name="to" defaultValue={q.to} className="ml-1 rounded-md border bg-background px-2 py-1" />
          </label>
          <Button type="submit" variant="outline">Apply</Button>
        </form>
      ) : null}
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">{error}</p> : null}
      {data && "from" in window ? <Board data={data} label={window.label ?? ""} page={readPage(q.page)} period={period} shop={shop} from={q.from} to={q.to} /> : null}
    </Shell>
  );
}

function Board({
  data,
  label,
  page,
  period,
  shop,
  from,
  to,
}: {
  data: RetailDiscount;
  label: string;
  page: number;
  period: string;
  shop: string;
  from?: string;
  to?: string;
}) {
  const till = tillOf(data.discount, data.barcode);
  const gross = data.net + data.discount;
  const rate = gross > 0 ? (data.discount / gross) * 100 : null;
  const shops = slicePage(data.shops, page);
  const flagged = data.types.filter((row) => row.status !== "approved" && row.status !== "markdown" && (row.discount > 0 || row.bills > 0));
  return (
    <>
      <ReadMore
        text={`${label}${data.from === data.to ? ` · ${data.from}` : ` · ${data.from} to ${data.to}`}. Sales include GST. Gift-card redemptions are out. Discount percent is on sales before returns, because a return does not undo the discount.`}
        lines={2}
        className="mt-4 text-sm text-muted-foreground"
      />
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Bills" value={num.format(data.bills)} detail="Sales bills" />
        <Stat label="Net sales" value={money(data.net - data.returns)} detail={`After ${money(data.returns)} of returns`} />
        <Stat label="Total discount" value={money(data.discount)} detail={rate == null ? "No sales to compare" : `${rate.toFixed(1)}% of sales before returns`} />
        <Stat label="Loyalty redeemed" value={money(data.loyalty)} detail="Taken off the bill" />
      </section>
      <section className="mt-4 grid gap-3 lg:grid-cols-2">
        <Split
          title="Price-tag markdown"
          value={money(data.barcode)}
          detail={`${data.discount ? Math.round((data.barcode / data.discount) * 100) : 0}% of all discount. Set by head office on the price tag, including on full-price bills.`}
        />
        <Split
          title="Applied at the till"
          value={money(till)}
          detail={`${data.discount ? Math.round((till / data.discount) * 100) : 0}% of all discount. The scheme the cashier picked. This is the part to control.`}
        />
      </section>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">By coupon</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Coupon", "Bills", "Of bills", "Discount", "Average per bill", "What it is"].map((head, index) => (
                <TableHead key={head} className={index && index < 5 ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.types.length ? data.types.map((row) => <TypeRow key={row.type} row={row} bills={data.bills} />) : (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">No bills in this period.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">By shop</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Shop", "Bills", "Net sales", "Discount", "Price tag", "Till", "Coupons used", "Loyalty"].map((head, index) => (
                <TableHead key={head} className={index && index !== 6 ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shops.rows.length ? shops.rows.map((row) => <ShopRow key={row.loc} row={row} />) : (
              <TableRow>
                <TableCell colSpan={8} className="text-muted-foreground">No shops in this period.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <Pager {...shops} href={(n) => pageHref("/retail/discount", { period: period === "30d" ? undefined : period, shop: shop || undefined, from: period === "custom" ? from : undefined, to: period === "custom" ? to : undefined }, n)} />
      <ReadMore
        text={`Total discount is the price-tag markdown plus what was applied at the till. Only Buy 2 Get 1 Free is an approved till scheme. The voucher code itself is not stored, only the coupon type.${flagged.length ? ` Other till schemes in this range: ${flagged.map((row) => `${row.label} (${money(row.discount)}, ${num.format(row.bills)} bills)`).join("; ")}.` : " No till scheme other than Buy 2 Get 1 Free in this range."}${data.giftBills ? ` Gift-card redemptions in this range: ${num.format(data.giftBills)} ${data.giftBills === 1 ? "bill" : "bills"}, ${money(data.giftNet)}. That is other-channel revenue and is already left out of the figures above.` : ""}`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
    </>
  );
}

function TypeRow({ row, bills }: { row: DiscountType; bills: number }) {
  const status = STATUS[row.status];
  return (
    <TableRow>
      <TableCell>
        {row.label} <span className={status.className}>{status.word}</span>
      </TableCell>
      <TableCell className="text-right">{num.format(row.bills)}</TableCell>
      <TableCell className="text-right">{bills ? ((row.bills / bills) * 100).toFixed(0) + "%" : "—"}</TableCell>
      <TableCell className="text-right">{money(row.discount)}</TableCell>
      <TableCell className="text-right">{row.bills ? money(row.discount / row.bills) : "—"}</TableCell>
      <TableCell className="text-muted-foreground">{row.what}</TableCell>
    </TableRow>
  );
}

function ShopRow({ row }: { row: DiscountShop }) {
  const gross = row.net + row.discount;
  const rate = row.net > 0 || row.discount > 0 ? (row.discount / gross) * 100 : null;
  const tone = rate == null ? "" : rate >= 15 ? "text-red-700" : rate >= 10 ? "text-amber-700" : "text-emerald-700";
  const coupons = row.coupons.filter((coupon) => coupon.type !== "No Discount" && (coupon.bills > 0 || coupon.discount > 0));
  return (
    <TableRow>
      <TableCell>{row.name}</TableCell>
      <TableCell className="text-right">{num.format(row.bills)}</TableCell>
      <TableCell className="text-right">{money(row.net - row.returns)}</TableCell>
      <TableCell className={`text-right ${tone}`}>{rate == null ? "—" : `${money(row.discount)} · ${rate.toFixed(1)}%`}</TableCell>
      <TableCell className="text-right">{money(row.barcode)}</TableCell>
      <TableCell className="text-right">{money(tillOf(row.discount, row.barcode))}</TableCell>
      <TableCell>{coupons.length ? coupons.map((coupon) => `${coupon.chip} ${num.format(coupon.bills)}`).join(", ") : "None"}</TableCell>
      <TableCell className="text-right">{money(row.loyalty)}</TableCell>
    </TableRow>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-medium">{value}</div>
      <div className="mt-1 text-sm text-muted-foreground">{detail}</div>
    </div>
  );
}

function Split({ title, value, detail }: { title: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{title}</div>
      <div className="mt-1 text-lg font-medium">{value}</div>
      <ReadMore text={detail} lines={2} className="mt-1 text-sm text-muted-foreground" />
    </div>
  );
}
