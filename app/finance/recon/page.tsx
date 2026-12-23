import { Info } from "@/components/info";
import { BOARD_WAIT_MS, BOOKING_GAP_RED_PCT, FLAG } from "@/lib/constants";
import type { Board } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { requireModule } from "@/lib/access";
import { boardConfigured, getBoard } from "@/lib/live/ecom-board";
import { getBookingGap } from "@/lib/live/finance-booking-gap";
import { getCashRecon } from "@/lib/live/finance-cash-recon";
import { getFinanceToday } from "@/lib/live/finance-today";
import { readFinanceControls } from "@/lib/live/finance-controls-config";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => (n < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(n)));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? ""} ${m.slice(0, 4)}`;
const pct = (n: number | null) => (n == null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(1)}%`);

// PostEx's payment states come with the E-com Ops board (Shopify, PostEx and GTech), whose first read after a restart
// takes a minute or two. Past the wait the section says so; the read goes on and the next load shows it.
async function loadBoard(): Promise<{ board: Board | null; note: string }> {
  if (!boardConfigured()) return { board: null, note: "Shopify is not connected, so the PostEx payment read cannot run." };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const board = await Promise.race([getBoard(), new Promise<null>((r) => { timer = setTimeout(() => r(null), BOARD_WAIT_MS); })]);
    return board ? { board, note: "" } : { board: null, note: "PostEx payments are still being read (the first read after a restart takes a minute or two). Reload this page shortly." };
  } catch {
    return { board: null, note: "The PostEx payment read failed, so what PostEx has paid is not shown. Try again in a minute." };
  } finally {
    clearTimeout(timer);
  }
}

// Reconciliation: the same money from two sources. Cash collected at the till against cash banked, per shop, from the
// daily sales reports (GTech); cash on delivery delivered against what the courier has paid (PostEx); and what online
// customers were charged against what GTech's daily e-commerce entry records. Finance module only.
export default async function ReconPage() {
  const email = await requireModule("finance");
  const { controls } = await readFinanceControls();
  const [data, gap, feed, { board, note: boardNote }] = await Promise.all([
    getCashRecon().then((v) => v, () => null),
    getBookingGap().then((v) => v, () => null),
    getFinanceToday().then((v) => v, () => null),
    loadBoard(),
  ]);
  const error = data ? "" : "GTech did not answer, so no figures are shown. Try again in a minute.";
  const px = board?.postex ?? null;
  const pxDue = px ? px.settled.net + px.unsettled.net : 0;
  const others = (feed?.couriers ?? []).filter((c) => !/postex/i.test(c.courier));
  const g = gap?.last_30d;
  const gapRed = (r: { gap_pct: number | null }) => r.gap_pct != null && r.gap_pct > BOOKING_GAP_RED_PCT;
  const t = data?.totals;
  const rateCls = !t ? "" : t.deposit_pct < controls.unbanked.red_deposit_pct ? "text-red-700" : t.deposit_pct < controls.unbanked.amber_deposit_pct ? "text-amber-700" : "text-emerald-700";

  return (
    <Shell title="Finance: reconciliation" email={email}>
      <FinanceNav active="recon" />
      <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">The same money from two independent sources. A gap is a mistake to chase or a leak to plug. It is not proof of loss until it has been checked against the bank statements.</Info></p>

      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Cash banking: collected against banked</h2>
      {error ? <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">{error}</AlertDescription></Alert> : null}
      {data && t ? (
        <>
          <p className="mt-1 text-xs text-muted-foreground">Last {data.window_days} days from each shop&apos;s daily sales report, read {data.generated} PKT. <Info>Banked = deposited in the bank + sent to head office + sent to the agency. Not banked = collected − banked − shop expenses. Shop flags: investigate under 50% banked, watch under 80%, low volume under Rs 50,000 collected.</Info></p>
          <section className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Cash collected" value={money(t.cash_collected)} sub={`${t.stores_reporting} shops reporting`} />
            <Stat label="Banked" value={`${t.deposit_pct.toFixed(1)}%`} sub={`${money(t.banked)} of the cash collected`} cls={rateCls} />
            <Stat label="Not yet banked" value={money(t.unbanked)} sub={`${t.stores_investigate} shops to investigate`} />
            <Stat label="Cash sitting in shops" value={money(t.float_now)} sub="latest closing float per shop" />
          </section>
          <Card className="mt-3 py-0">
            <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  <TableHead className="text-right">Collected</TableHead>
                  <TableHead className="text-right">Deposited</TableHead>
                  <TableHead className="text-right">To head office</TableHead>
                  <TableHead className="text-right">To agency</TableHead>
                  <TableHead className="text-right">Expenses</TableHead>
                  <TableHead className="text-right">Banked %</TableHead>
                  <TableHead className="text-right">Not banked</TableHead>
                  <TableHead className="text-right">Float now</TableHead>
                  <TableHead>Last report</TableHead>
                  <TableHead>Flag</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.shops.map((s) => (
                  <TableRow key={s.code}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.cash_collected)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.deposited)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.to_ho)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.to_agency)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.expenses)}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.deposit_pct.toFixed(1)}%</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.unbanked)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.float_now)}</TableCell>
                    <TableCell>
                      {s.last_day} <span className="text-xs text-muted-foreground">({s.days_reported} days)</span>
                    </TableCell>
                    <TableCell className={FLAG[s.flag].cls}>{FLAG[s.flag].text}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data.shops.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No daily sales reports in this window.</p> : null}
            </CardContent>
          </Card>
        </>
      ) : null}

      <h2 id="cod" className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Courier cash on delivery: delivered against paid to us</h2>
      {px && board ? (
        <>
          <p className="mt-1 text-xs text-muted-foreground">PostEx parcels booked since {board.window.from}; PostEx {board.sources.postex}. <Info>Each delivered parcel&apos;s payment state is read from PostEx. Net = cash on delivery less PostEx&apos;s delivery charges. Each receipt below is one PostEx payment: match it to the credit on the bank statement.</Info></p>
          <section className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Delivered, net of charges" value={money(pxDue)} sub={`${pkr.format(px.settled.n + px.unsettled.n)} delivered parcels`} />
            <Stat label="Paid to us by PostEx" value={money(px.settled.net)} sub={`${pkr.format(px.settled.n)} parcels${pxDue > 0 ? ` · ${((100 * px.settled.net) / pxDue).toFixed(1)}% of the net delivered` : ""}`} cls="text-emerald-700" />
            <Stat label="Delivered, not yet paid" value={money(px.unsettled.net)} sub={`${pkr.format(px.unsettled.n)} parcels · COD ${money(px.unsettled.cod)}`} cls={px.unsettled.net > 0 ? "text-amber-700" : ""} />
            <Stat label="Not paid, booked over 7 days ago" value={money(px.unsettled.over7_net)} sub={`${pkr.format(px.unsettled.over7)} parcels to chase`} cls={px.unsettled.over7 > 0 ? "text-red-700" : "text-emerald-700"} />
          </section>
          {px.unknown > 0 ? <p className="mt-2 text-xs text-amber-700">{pkr.format(px.unknown)} delivered parcels are in none of these figures: their payment state is still being read from PostEx. Reload in a minute.</p> : null}
          <Card className="mt-3 py-0">
            <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PostEx payment receipt</TableHead>
                  <TableHead>Paid on</TableHead>
                  <TableHead className="text-right">Parcels</TableHead>
                  <TableHead className="text-right">Net paid</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {px.receipts.map((r) => (
                  <TableRow key={r.cpr}>
                    <TableCell className="font-medium">{r.cpr}</TableCell>
                    <TableCell>{r.date}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(r.n)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.net)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {px.receipts.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No PostEx payment in this window yet.</p> : null}
            </CardContent>
          </Card>
          <p className="mt-2 text-xs text-muted-foreground">The latest 20 receipts, counting only parcels booked in this window. The parcels not paid yet: <Link href="/ecom-ops?card=cod_owed" className="underline">E-com Ops</Link>.</p>
        </>
      ) : (
        <Alert variant="warning" className="mt-2"><AlertDescription className="text-inherit">{boardNote || `PostEx was not read (${board?.sources.postex ?? "no answer"}), so what PostEx has paid is not shown.`}</AlertDescription></Alert>
      )}
      {others.length ? (
        <>
          <Card className="mt-3 py-0">
            <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Other couriers, dispatched in 30 days</TableHead>
                  <TableHead className="text-right">Parcels</TableHead>
                  <TableHead className="text-right">COD value</TableHead>
                  <TableHead>Paid to us</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {others.map((c) => (
                  <TableRow key={c.courier}>
                    <TableCell className="font-medium">{c.courier}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(c.parcels)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(c.cod_value)}</TableCell>
                    <TableCell className="text-muted-foreground">Not known: this courier has no payment feed</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </CardContent>
          </Card>
          <p className="mt-2 text-xs text-muted-foreground">Dispatched side only, from GTech: COD orders marked Dispatched. Check these against the courier&apos;s own statement in <Link href="/finance/courier" className="underline">Courier</Link>.</p>
        </>
      ) : null}

      <h2 id="booking" className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">E-commerce booking in GTech: charged against recorded</h2>
      {gap && g ? (
        <>
          <p className="mt-1 text-xs text-muted-foreground">Last {gap.window_days} days to yesterday, read {gap.generated} PKT. <Info>Charged = what online customers actually paid, from the order lines GTech holds (tbl_oe_orders, by booking date). Recorded = GTech&apos;s daily e-commerce entry (WholeSale at the e-commerce location), which is booked at list price with no discount. The gap is how much anyone reading that entry overstates online sales. Red above {BOOKING_GAP_RED_PCT}%.</Info></p>
          <section className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Customers were charged" value={money(g.real)} sub={`${pkr.format(g.orders)} orders`} />
            <Stat label="GTech daily entry records" value={money(g.recorded)} sub={`${pkr.format(g.bills)} bills`} />
            <Stat label="Booking gap" value={money(g.gap)} sub={`${pct(g.gap_pct)} against what was charged`} cls={gapRed(g) ? "text-red-700" : "text-emerald-700"} />
            <Stat label="Online discount given" value={money(g.discount)} sub="not recorded in the daily entry" />
          </section>
          <Card className="mt-3 py-0">
            <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Orders</TableHead>
                  <TableHead className="text-right">Charged</TableHead>
                  <TableHead className="text-right">Bills</TableHead>
                  <TableHead className="text-right">Recorded</TableHead>
                  <TableHead className="text-right">Gap</TableHead>
                  <TableHead className="text-right">Gap %</TableHead>
                  <TableHead className="text-right">Discount given</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {gap.months.map((m, i) => (
                  <TableRow key={m.month}>
                    <TableCell className="font-medium">{monthName(m.month)}{i === 0 ? <span className="text-xs font-normal text-muted-foreground"> (to yesterday)</span> : null}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(m.orders)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(m.real)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(m.bills)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(m.recorded)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(m.gap)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${gapRed(m) ? "text-red-700" : ""}`}>{pct(m.gap_pct)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(m.discount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </CardContent>
          </Card>
        </>
      ) : (
        <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">GTech did not answer, so the booking gap is not shown. Try again in a minute.</AlertDescription></Alert>
      )}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Other checks</h2>
      <ul className="mt-2 list-disc pl-5 text-sm">
        <li>
          Courier statements against GTech challans: <Link href="/finance/courier" className="underline">Courier</Link>.
        </li>
        <li>
          GiftKarte redemptions against their statement and payment: <Link href="/finance/working-capital#giftkarte" className="underline">Working capital</Link>.
        </li>
        <li>
          Bank statement lines: <Link href="/finance/bank" className="underline">Bank statements</Link>.
        </li>
      </ul>
    </Shell>
  );
}

function Stat({ label, value, sub, cls }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-xl font-semibold tabular-nums ${cls ?? ""}`}>{value}</p>
        {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}
