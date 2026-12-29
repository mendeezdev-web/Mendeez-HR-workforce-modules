import { Info } from "@/components/info";
import { CARD_SLIP_ONLY_FROM, CASH_FINANCE_ROLES, MONTH_NAMES, PRESETS } from "@/lib/constants";
import Link from "next/link";
import { LinkTabs } from "@/components/link-tabs";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CashEntriesTable } from "@/components/cash-entries";
import { CashEntryForm, CashNotice, VoidEntryForm } from "@/components/cash-forms";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addCashEntry, reviewReward, voidCashEntry } from "@/lib/actions/shop-cash";
import { cardRecon, cashRecon, expenseRecon, readPeriod, rewardAudit } from "@/lib/cash-period";
import { checksLastMonth, getRewardLedger } from "@/lib/live/reward-ledger";
import { monthBefore } from "@/lib/commission-close";
import { CashAlerts } from "@/components/cash-alerts";
import { SlipLinks } from "@/components/slip-links";
import { person, requireCash, shopLock } from "@/lib/access";
import { mayWriteCash, pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { flagsFor } from "@/lib/bill-flags";
import { canReviewRewards, getOutletCash } from "@/lib/live/outlet-cash";
import { pktToday } from "@/lib/services/dates";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

function num(value: number) {
  return pkr.format(Math.round(value));
}

function signed(value: number) {
  const n = Math.round(value);
  return (n > 0 ? "+" : n < 0 ? "−" : "") + pkr.format(Math.abs(n));
}

function dayLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return stamp || "—";
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.length > 10 ? stamp.slice(11, 16) : "";
  return time ? `${label} ${time}` : label;
}

function monthLabel(month: string) {
  const index = Number(month.slice(5, 7)) - 1;
  return `${MONTH_NAMES[index] || month} ${month.slice(0, 4)}`;
}

export default async function OutletCashPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; page?: string; open?: string; list?: string; exp?: string; rw?: string; saved?: string; e?: string; p?: string; from?: string; to?: string }>;
}) {
  const email = await requireCash();
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const [data, ledger] = await Promise.all([
    getOutletCash(shop.code),
    getRewardLedger().catch((e) => {
      console.warn("[outlets/cash] commission ledger:", e instanceof Error ? e.message : "read failed");
      return null;
    }),
  ]);
  // the look-back period (the old app's period bar): a preset, or any from-to inside the three months the feed holds
  const period = readPeriod(raw, data.today, data.feedFrom);
  const periodLabel = period.from === period.to ? dayLabel(period.from) : `${dayLabel(period.from)} – ${dayLabel(period.to)}`;
  const cash = cashRecon(data.allDays, period.from, period.to);
  const card = cardRecon(data.allDays, period.from, period.to);
  const expenses = expenseRecon(data.allEntries, data.allDays, period.from, period.to);
  const rewards = ledger ? rewardAudit(ledger, shop.code, data.allEntries, period.from, period.to) : null;
  // on the 1st to the 3rd last month's rewards are still being recorded, so what is missing is said whatever the period
  const lastMonth = monthBefore(data.today);
  const lastRewards = ledger && checksLastMonth(data.today) ? rewardAudit(ledger, shop.code, data.allEntries, `${lastMonth}-01`, `${lastMonth}-31`) : null;
  const rewardExpenses = expenses.rows.filter((row) => row.reward);
  const otherExpenses = expenses.rows.filter((row) => !row.reward);
  const reviewer = canReviewRewards(email);
  const writes = await mayWriteCash(email, shop.code);
  const notFiled = data.allDays.filter((day) => day.date >= period.from && day.date <= period.to && !day.filed && day.net > 0).length;
  const inPeriod = data.allEntries
    .filter((entry) => (entry.date >= period.from && entry.date <= period.to) || (entry.at.slice(0, 10) >= period.from && entry.at.slice(0, 10) <= period.to))
    .sort((a, b) => (b.date + b.at).localeCompare(a.date + a.at));
  const earlier = slicePage(data.earlier, readPage(raw.open));
  const entries = slicePage(inPeriod, readPage(raw.list));
  const expenseRows = slicePage([...expenses.rows].reverse(), readPage(raw.exp));
  const rewardRows = slicePage(rewards?.rows || [], readPage(raw.rw));
  const query = { shop: shop.code, from: period.from, to: period.to };
  const backHref = pageHref("/outlets/cash", query, readPage(raw.rw), "rw");

  return (
    <Shell title="Cash" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/cash?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <p className="mt-3 text-sm">
        The petty-cash box has its own page, with the float, the balance and the expense form:{" "}
        <Link href={`/outlets/petty?shop=${shop.code}`} className="underline">open petty cash</Link>.
      </p>
      <ReadMore
        text={`${shop.name}. Cash to deposit is till cash, minus cash refunds, minus cash moved into the petty box, minus deposits already recorded. Card sales never go into the drawer. The drawer and the petty box start at the shop’s first saved count; days before that count are not treated as cash still in hand. Expenses and staff till-cash rewards leave the petty box, not the drawer; the cash for them is the petty top-up taken from sales, and that top-up is deducted from the deposit. Card settled is the settlement slip the shop records for that day, with its photo. Days before ${dayLabel(CARD_SLIP_ONLY_FROM)} with no slip show the Daily Sales Report figure.${data.feedTo ? ` Full days run through ${dayLabel(data.feedTo)}.` : ""}${data.saved ? ` Saved ${dayLabel(data.saved)}.` : ""} Deposits, petty top-ups, expenses, card batches and counts are entered below, and listed at the foot of the page. Punch the deposit and the Daily Sales Report in GTech as before.`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      <CashNotice flag={raw.saved ? "saved" : raw.e} />
      {writes ? (
        <>
          <CashEntryForm
            key={shop.code}
            action={addCashEntry}
            shops={shops}
            lockedCode={locked || null}
            defaultCode={shop.code}
            today={pktToday()}
            openDays={data.openDays}
            latestDay={data.latest?.date || ""}
            finance={!locked && CASH_FINANCE_ROLES.has(person(email)?.role || "")}
          />
          <VoidEntryForm action={voidCashEntry} />
        </>
      ) : null}
      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={`${data.error} This is not a zero balance.`} lines={2} /></CardContent></Card> : null}
      {data.alert ? <CashAlerts alerts={[data.alert]} one /> : null}
      {lastRewards?.notRecordedCount ? (
        <Card className="mt-4">
          <CardContent>
            {lastRewards.notRecordedCount} staff till {lastRewards.notRecordedCount === 1 ? "reward" : "rewards"} of {monthLabel(lastMonth)} ({money(lastRewards.notRecorded)}) {lastRewards.notRecordedCount === 1 ? "is" : "are"} not recorded yet.{" "}
            <Link href={`/outlets/cash?shop=${shop.code}&p=last#rewards`} className="underline">See them</Link>.
          </CardContent>
        </Card>
      ) : null}
      {data.needsGolive ? (
        <Card className="mt-4">
          <CardContent>
            <ReadMore text={`Since ${dayLabel("2026-09-15")} deposits, petty top-ups, and expenses stay closed until this shop saves its first count of the drawer and the petty box.`} lines={2} />
          </CardContent>
        </Card>
      ) : null}

      {data.waiting.length ? (
        <Card className="mt-4">
          <CardContent>
            Recorded for a day the till has no full figures for yet, so not in any day below until it has:{" "}
            {data.waiting.map((entry) => `${entry.type === "deposit" ? "deposit" : "petty top-up"} ${money(entry.amount)} for ${dayLabel(entry.date)} (${entry.id})`).join("; ")}.
            {data.waiting.some((entry) => entry.type === "deposit") ? " A deposit is dated by the sales day its cash came from. If it was for an earlier day, void it and record it again for that day." : ""}
          </CardContent>
        </Card>
      ) : null}

      {data.latest ? (
        <>
          <h2 className="mt-4 text-sm font-medium">{dayLabel(data.latest.date)} — takings to deposit</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Cash to deposit" value={money(data.latest.toDeposit)} />
            <Tile label="Card sales" value={money(data.latest.card)} detail={data.latest.card > 0 && data.latest.settled === 0 ? "Not settled" : data.latest.settled ? `Settled ${money(data.latest.settled)}${data.latest.settledHere ? "" : " on the Daily Sales Report"}` : ""} />
            <Tile label="Bills" value={String(data.latest.bills)} detail={`Net ${money(data.latest.net)}`} />
            <Tile label="Drawer should hold" value={data.drawer == null ? "—" : money(data.drawer)} detail="Cash not yet deposited since the first count" />
          </div>
          <ReadMore
            text={`Cash sales ${money(data.latest.cash)}${data.latest.topups ? ` − ${money(data.latest.topups)} to the petty box` : ""}${data.latest.refund ? ` − ${money(data.latest.refund)} cash refunds` : ""}${data.latest.deposited ? ` − ${money(data.latest.deposited)} already recorded` : ""}.${data.latest.loyalty ? ` Loyalty ${money(data.latest.loyalty)}.` : ""}${data.latest.filed ? ` Daily Sales Report is punched${data.latest.dsrDeposit ? `, with a deposit of ${money(data.latest.dsrDeposit)}` : ""}.` : ` Daily Sales Report for ${dayLabel(data.latest.date)} is not punched yet.`}${data.latest.depositMissing ? " The deposit recorded here is not on that day’s Daily Sales Report." : ""}`}
            lines={3}
            className="mt-3 text-sm text-muted-foreground"
          />
        </>
      ) : null}

      {data.partial && data.partial.d !== data.latest?.date ? (
        <ReadMore
          text={`Till read for ${dayLabel(data.partial.d)}${data.partial.asOf ? `, as of ${dayLabel(data.partial.asOf)}` : ""}: ${data.partial.bills} bills, cash ${money(data.partial.cash)}, card ${money(data.partial.card)}. This is not a full day, so it is not in the deposit figure.`}
          lines={2}
          className="mt-3 text-sm text-muted-foreground"
        />
      ) : null}

      {data.petty ? (
        <>
          <h2 className="mt-6 text-sm font-medium">Petty-cash box</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Should hold now" value={money(data.petty.balance)} />
            <Tile label="Pending petty cash deposit" value={money(data.petty.pending)} detail={data.petty.leftover ? `Left from last month ${money(data.petty.leftover)}${data.petty.pendingDeposited ? `, deposited ${money(data.petty.pendingDeposited)}` : ""}` : "Nothing left from last month"} />
            <Tile label="Taken from sales" value={money(data.petty.topups)} />
            <Tile label="Expenses" value={money(data.petty.expenses)} />
          </div>
          <ReadMore
            text={`${monthLabel(data.month)}. ${data.petty.countedNow ? "Counted at the start" : "Opening"} ${money(data.petty.opening)} + ${money(data.petty.topups)} from sales${data.petty.received ? ` + ${money(data.petty.received)} received, not from sales` : ""} − ${money(data.petty.expenses)} expenses${data.petty.bankedFromMonth ? ` − ${money(data.petty.bankedFromMonth)} of this month’s cash deposited in the bank` : ""}${data.petty.corrections ? ` ${data.petty.corrections < 0 ? "−" : "+"} ${money(Math.abs(data.petty.corrections))} corrected by finance` : ""} = ${money(data.petty.balance)} the box should hold now. What the box held at the end of last month does not stay with the shop: it is the pending petty cash deposit${data.petty.leftover ? ` (${money(data.petty.leftover)} left, ${money(data.petty.pendingDeposited)} deposited, ${money(data.petty.pending)} still to deposit)` : ""}. Record that deposit below as “Pending petty cash deposit”, with the slip photo. A count finds both together: ${money(data.petty.box)}. A month’s petty record closes 3 days after the month ends.`}
            lines={3}
            className="mt-3 text-sm text-muted-foreground"
          />
        </>
      ) : null}

      <h2 className="mt-6 text-sm font-medium">Expenses and staff till rewards, {periodLabel}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Expenses recorded" value={money(otherExpenses.reduce((sum, row) => sum + row.amount, 0))} detail={`${otherExpenses.length} ${otherExpenses.length === 1 ? "entry" : "entries"}, staff till rewards not included`} />
        <Tile label="Staff till rewards recorded" value={money(rewardExpenses.reduce((sum, row) => sum + row.amount, 0))} detail={`${rewardExpenses.length} ${rewardExpenses.length === 1 ? "entry" : "entries"}`} />
        <Tile label="Staff till rewards earned (till)" value={rewards ? money(rewards.earned) : "—"} detail={rewards ? `${rewards.rows.length} ${rewards.rows.length === 1 ? "purchase" : "purchases"}` : "could not be read just now"} />
        <Tile label="Rewards not recorded yet" value={rewards ? money(rewards.notRecorded) : "—"} detail={rewards ? `${rewards.notRecordedCount} of ${rewards.rows.length} purchases` : ""} tone={rewards && rewards.notRecorded > 0 ? "text-red-700" : ""} />
      </div>
      <p className="mt-2 text-sm text-muted-foreground"><Info label="How this works">To record one, choose Expense from the petty box or Staff till reward under “What is it” in the form above. Full lists:{" "}<a href="#expenses" className="underline">expenses</a> · <a href="#rewards" className="underline">staff till rewards</a>. The period is changed in the Reconciliation section below.</Info></p>

      <h2 className="mt-6 text-sm font-medium">Daily close count</h2>
      <ReadMore
        text={`${data.drawer == null ? "No count is saved, so there is no figure for what the drawer should hold." : `The drawer should hold ${money(data.drawer)}. The petty box should hold ${data.petty ? `${money(data.petty.box)}${data.petty.pending ? ` (${money(data.petty.balance)} of this month plus ${money(data.petty.pending)} waiting to be deposited)` : ""}` : "—"}.`}${data.lastCount ? ` Last count ${dayLabel(data.lastCount.date)}: drawer ${money(data.lastCount.drawer)}, box ${money(data.lastCount.petty)}.` : " No count is saved yet."}${data.lastCount?.variance ? ` The drawer count was ${data.lastCount.variance > 0 ? "over" : "short"} by ${money(Math.abs(data.lastCount.variance))} against the expected figure.` : ""}`}
        lines={2}
        className="mt-2 text-sm text-muted-foreground"
      />

      {earlier.total ? (
        <>
          <h2 className="mt-6 text-sm font-medium">Still open from earlier days</h2>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead className="text-right">Still to deposit</TableHead>
                  <TableHead>Card</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {earlier.rows.map((row) => (
                  <TableRow key={row.date}>
                    <TableCell>{dayLabel(row.date)}</TableCell>
                    <TableCell className="text-right">{money(row.still)}</TableCell>
                    <TableCell>{row.cardOpen ? "Not settled" : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager {...earlier} href={(n) => pageHref("/outlets/cash", query, n, "open")} />
        </>
      ) : null}

      <section id="period" className="mt-8 scroll-mt-4">
        <h2 className="text-base font-semibold">Reconciliation, {periodLabel}</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <LinkTabs
            label="Period"
            className="mt-0"
            items={PRESETS.map((item) => ({ href: `/outlets/cash?shop=${shop.code}&p=${item.id}#period`, label: item.label, current: period.preset === item.id }))}
          />
          <form method="get" action="/outlets/cash#period" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="shop" value={shop.code} />
            <Label className="grid justify-items-start gap-1 text-xs leading-normal font-normal text-muted-foreground">
              From
              <Input type="date" name="from" defaultValue={period.from} min={data.feedFrom || undefined} max={data.today} className="h-9 w-auto text-sm text-foreground" />
            </Label>
            <Label className="grid justify-items-start gap-1 text-xs leading-normal font-normal text-muted-foreground">
              To
              <Input type="date" name="to" defaultValue={period.to} min={data.feedFrom || undefined} max={data.today} className="h-9 w-auto text-sm text-foreground" />
            </Label>
            <Button type="submit" size="sm">Apply</Button>
          </form>
          <a href={`/outlets/cash/export?shop=${shop.code}&from=${period.from}&to=${period.to}`} className={cn(buttonVariants({ variant: "outline" }), "ml-auto")}>Download CSV, all sections</a>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{period.note ? ` ${period.note}` : ""}{data.feedFrom ? ` The cash figures go back to ${dayLabel(data.feedFrom)}; full days run through ${dayLabel(data.feedTo)}.` : ""} <Info>Every figure below is worked out from the till and from what is recorded here; nothing in it is typed in.</Info></p>

        <h3 className="mt-6 text-sm font-medium">Cash reconciliation</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Tile label="Cash sales (till)" value={money(cash.tot.sales)} />
          <Tile label="− Refunds − to petty box" value={money(cash.tot.refunds + cash.tot.topups)} detail={`refunds ${money(cash.tot.refunds)} · petty ${money(cash.tot.topups)}`} />
          <Tile label="= Should be deposited" value={money(cash.tot.should)} />
          <Tile label="Deposited (recorded here)" value={money(cash.tot.deposited)} detail={`in GTech DSR ${money(cash.tot.gtech)}`} />
          <Tile label="Difference" value={signed(cash.tot.diff)} detail={cash.tot.diff > 0 ? "not yet deposited" : cash.tot.diff < 0 ? "more recorded than the period's cash" : "all deposited"} tone={cash.tot.diff > 9 ? "text-amber-700" : cash.tot.diff < -9 ? "text-red-700" : "text-emerald-700"} />
        </div>
        {period.preset === "this" ? (
          <p className="mt-2 text-sm text-muted-foreground">
            After a deposit recorded on a later day is set against the earlier days still open, this month still has {money(data.monthStill)} to deposit.
          </p>
        ) : null}
        {notFiled ? <p className="mt-2 text-sm text-amber-700">{notFiled} {notFiled === 1 ? "day has" : "days have"} sales and no Daily Sales Report yet.</p> : null}
        <div className="mt-3 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead className="text-right">Cash sales</TableHead>
                <TableHead className="text-right">− Refunds</TableHead>
                <TableHead className="text-right">− To petty box</TableHead>
                <TableHead className="text-right">= Should deposit</TableHead>
                <TableHead className="text-right">Deposited here</TableHead>
                <TableHead className="text-right">In GTech DSR</TableHead>
                <TableHead className="text-right">Difference (day)</TableHead>
                <TableHead className="text-right">Not yet deposited (running)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cash.rows.map((row) => (
                <TableRow key={row.d}>
                  <TableCell>{dayLabel(row.d)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(row.sales)}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.refunds ? num(row.refunds) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.topups ? num(row.topups) : "—"}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{num(row.should)}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.deposited ? num(row.deposited) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.filed ? num(row.gtech || 0) : <span className="text-muted-foreground">not punched</span>}</TableCell>
                  <TableCell className={`text-right tabular-nums ${row.diff > 9 ? "text-amber-700" : row.diff < -9 ? "text-red-700" : "text-emerald-700"}`}>{signed(row.diff)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(row.running)}</TableCell>
                </TableRow>
              ))}
              {cash.rows.length ? (
                <TableRow className="border-t-2 font-semibold">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{num(cash.tot.sales)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(cash.tot.refunds)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(cash.tot.topups)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(cash.tot.should)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(cash.tot.deposited)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(cash.tot.gtech)}</TableCell>
                  <TableCell className="text-right tabular-nums">{signed(cash.tot.diff)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(cash.tot.diff)}</TableCell>
                </TableRow>
              ) : (
                <TableRow><TableCell colSpan={9} className="text-muted-foreground">No cash in this period.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        <p className="mt-2 text-sm text-muted-foreground"><Info label="How this works">Should deposit = cash sales − cash refunds − cash moved into the petty box. Petty expenses, staff till rewards included, are paid from the petty box, so they are not deducted again. A deposit is dated by the sales day its cash came from.</Info></p>

        <h3 className="mt-8 text-sm font-medium">Card reconciliation</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Tile label="Card sales (till)" value={money(card.tot.sales)} />
          <Tile label="Settled" value={money(card.tot.settled)} detail={period.from < CARD_SLIP_ONLY_FROM ? `slips recorded here; before ${dayLabel(CARD_SLIP_ONLY_FROM)}, else GTech DSR` : "slips recorded here"} />
          <Tile label="Difference" value={signed(card.tot.diff)} tone={Math.abs(card.tot.diff) > 9 ? "text-amber-700" : "text-emerald-700"} />
          <Tile label="Days not settled" value={String(card.tot.unsettled)} tone={card.tot.unsettled ? "text-amber-700" : ""} />
        </div>
        <div className="mt-3 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead className="text-right">Card sales</TableHead>
                <TableHead className="text-right">Settled</TableHead>
                <TableHead className="text-right">Difference</TableHead>
                <TableHead>From</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {card.rows.map((row) => (
                <TableRow key={row.d}>
                  <TableCell>{dayLabel(row.d)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(row.sales)}</TableCell>
                  <TableCell className={`text-right tabular-nums ${row.sales > 0 && !row.settled ? "font-medium text-amber-700" : ""}`}>{row.settled ? num(row.settled) : "not settled"}</TableCell>
                  <TableCell className={`text-right tabular-nums ${Math.abs(row.diff) > 9 ? "text-amber-700" : "text-emerald-700"}`}>{signed(row.diff)}</TableCell>
                  <TableCell className="text-muted-foreground">{row.source === "here" ? "Slip recorded here" : row.source === "gtech" ? "GTech DSR" : "—"}</TableCell>
                </TableRow>
              ))}
              {card.rows.length ? (
                <TableRow className="border-t-2 font-semibold">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{num(card.tot.sales)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(card.tot.settled)}</TableCell>
                  <TableCell className="text-right tabular-nums">{signed(card.tot.diff)}</TableCell>
                  <TableCell />
                </TableRow>
              ) : (
                <TableRow><TableCell colSpan={5} className="text-muted-foreground">No card sales in this period.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        <h3 id="expenses" className="mt-8 scroll-mt-4 text-sm font-medium">Expenses from the petty box</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {money(expenses.total)} recorded here in {expenses.rows.length} {expenses.rows.length === 1 ? "entry" : "entries"}, against {money(expenses.topups)} taken into the box from sales. The Daily Sales Reports for these days carry {money(expenses.gtech)} of expenses.
        </p>
        {expenses.heads.length ? (
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Head</TableHead>
                  <TableHead className="text-right">Entries</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.heads.map((row) => (
                  <TableRow key={row.head}>
                    <TableCell>{row.head}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.n}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(row.amount)}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="border-t-2 font-semibold">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{expenses.rows.length}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(expenses.total)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        ) : null}
        <div className="mt-3 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead>Entry</TableHead>
                <TableHead>Head</TableHead>
                <TableHead>What</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>By</TableHead>
                <TableHead>Receipt</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenseRows.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{dayLabel(row.d)}</TableCell>
                  <TableCell className="tabular-nums">{row.id}</TableCell>
                  <TableCell>{row.head}</TableCell>
                  <TableCell className="max-w-80 whitespace-normal">{row.what || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(row.amount)}</TableCell>
                  <TableCell>{row.by || "—"}</TableCell>
                  <TableCell><SlipLinks slips={row.slips} oldPhotos={row.oldPhotos} /></TableCell>
                </TableRow>
              ))}
              {!expenseRows.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">No expenses recorded in this period.</TableCell></TableRow> : null}
            </TableBody>
          </Table>
        </div>
        <Pager {...expenseRows} href={(n) => pageHref("/outlets/cash", query, n, "exp")} />

        <h3 id="rewards" className="mt-8 scroll-mt-4 text-sm font-medium">Staff till-cash rewards</h3>
        {rewards ? (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              Earned on the till against recorded here, purchase by purchase.{rewards.flagged ? ` ${rewards.flagged} flagged for review (${rewards.flaggedOpen} recorded and not yet reviewed).` : ""}
              {rewards.detailFrom && (period.from < rewards.detailFrom || period.to > rewards.detailTo) ? ` Purchase detail is kept for the commission month, and for last month until the 3rd (${dayLabel(rewards.detailFrom)} to ${dayLabel(rewards.detailTo)}); other days are not listed.` : ""}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Tile label="Earned (till, purchase rule)" value={money(rewards.earned)} detail={`${rewards.rows.length} ${rewards.rows.length === 1 ? "purchase" : "purchases"}`} />
              <Tile label="Recorded here" value={money(rewards.recorded)} detail="with the bill photos" />
              <Tile label="Not recorded" value={money(rewards.notRecorded)} detail={`${rewards.notRecordedCount} of ${rewards.rows.length} purchases`} tone={rewards.notRecorded > 0 ? "text-red-700" : ""} />
              <Tile label="Other expenses" value={money(expenses.rows.filter((row) => !row.reward).reduce((sum, row) => sum + row.amount, 0))} detail={`${expenses.rows.filter((row) => !row.reward).length} in this period`} />
            </div>
            <div className="mt-3 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Day</TableHead>
                    <TableHead>Seller</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Bills</TableHead>
                    <TableHead>Flags and review</TableHead>
                    <TableHead className="text-right">Purchase net</TableHead>
                    <TableHead className="text-right">Reward</TableHead>
                    <TableHead className="text-right">Recorded</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rewardRows.rows.map((row) => (
                    <TableRow key={row.bills.join("+")}>
                      <TableCell className="align-top">{dayLabel(row.d)}</TableCell>
                      <TableCell className="max-w-56 whitespace-normal align-top">{row.seller}</TableCell>
                      <TableCell className="align-top">{row.customer || "—"}</TableCell>
                      <TableCell className="align-top tabular-nums">{row.bills.join(" + ")}{row.bills.length > 1 ? <span className="text-amber-700"> split</span> : null}</TableCell>
                      <TableCell className="max-w-72 whitespace-normal align-top">
                        {/* the review notes say how bills were joined, so only the people who review rewards see them */}
                        {reviewer ? flagsFor(email, row.flags).map((flag) => <p key={flag} className="text-amber-700">⚑ {flag}</p>) : null}
                        {row.review ? (
                          <p className={row.review.ok ? "text-emerald-700" : "text-red-700"}>
                            {row.review.ok ? "Looks right" : "Not right"}{row.review.note ? `: ${row.review.note}` : ""} · {row.review.by}
                          </p>
                        ) : row.paid && reviewer ? (
                          <form action={reviewReward} className="mt-1 flex flex-wrap items-center gap-1">
                            <input type="hidden" name="id" value={row.paid.id} />
                            <input type="hidden" name="back" value={backHref} />
                            <Input name="note" maxLength={300} placeholder="Note (needed for not right)" className="h-7 w-44 px-2 text-xs md:text-xs" />
                            <Button type="submit" name="ok" value="1" size="sm" variant="outline" className="h-7 px-2 text-xs">Looks right</Button>
                            <Button type="submit" name="ok" value="0" size="sm" variant="outline" className="h-7 px-2 text-xs">Not right</Button>
                          </form>
                        ) : !reviewer || !row.flags.length ? "—" : null}
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">
                        {num(row.net)}
                        {row.redeem ? <p className="text-xs text-muted-foreground">incl. loyalty points {num(row.redeem)}</p> : null}
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">{num(row.reward)}</TableCell>
                      <TableCell className="text-right align-top tabular-nums">
                        {row.paid ? (
                          <>
                            <span className={row.paid.amount < row.reward ? "text-amber-700" : ""}>{num(row.paid.amount)}</span>
                            <div className="text-xs text-muted-foreground">
                              {row.paid.id}
                              {row.paid.slips.length ? <SlipLinks slips={row.paid.slips} oldPhotos={0} /> : row.paid.oldPhotos ? " · photo in the old app" : " · no photo"}
                            </div>
                          </>
                        ) : (
                          <span className="font-medium text-red-700">Not recorded</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!rewardRows.total ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No purchase earned a till reward in this period.</TableCell></TableRow> : null}
                </TableBody>
              </Table>
            </div>
            <Pager {...rewardRows} href={(n) => pageHref("/outlets/cash", query, n, "rw")} />
            <p className="mt-2 text-sm text-muted-foreground"><Info label="How this works">Rewards are paid from the petty box and recorded above as an expense of the reward kind, naming the bill. {reviewer ? " A flagged reward is reviewed here: Looks right, or Not right with a few words why." : " Finance or the area manager reviews the flagged ones."}</Info></p>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">The commission ledger could not be read just now, so the purchases are not listed. Refresh in a minute.</p>
        )}

        <h3 className="mt-8 text-sm font-medium">Entries, {periodLabel}{" "}<Info>Every entry dated in the period or recorded in it, newest first. Use the entry number to void one recorded in error.</Info></h3>
        <CashEntriesTable entries={entries.rows} empty="Nothing recorded in this period." />
        <Pager {...entries} href={(n) => pageHref("/outlets/cash", query, n, "list")} />
      </section>
      {data.legacy ? <ReadMore text={`The running cash on the Daily Sales Report is separate: ${money(data.legacy.net)} as of ${dayLabel(data.legacy.lastFiled)}. The figures above start from the first count recorded here.`} lines={2} className="mt-3 text-sm text-muted-foreground" /> : null}
    </Shell>
  );
}

function Tile({ label, value, detail, tone = "" }: { label: string; value: string; detail?: string; tone?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
        {detail ? <p className="mt-1 text-sm text-muted-foreground">{detail}</p> : null}
      </CardContent>
    </Card>
  );
}
