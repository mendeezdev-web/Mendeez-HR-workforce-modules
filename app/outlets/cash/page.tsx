import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CashEntriesTable } from "@/components/cash-entries";
import { CashEntryForm, CashNotice, VoidEntryForm } from "@/components/cash-forms";
import { addCashEntry, voidCashEntry } from "@/lib/actions/shop-cash";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { getOutletCash } from "@/lib/live/outlet-cash";
import { pktToday } from "@/lib/services/dates";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function money(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return "Rs " + pkr.format(Math.round(value));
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
  return `${MONTHS[index] || month} ${month.slice(0, 4)}`;
}

export default async function OutletCashPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; page?: string; open?: string; list?: string; saved?: string; e?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletCash(shop.code);
  const days = slicePage(data.days, readPage(raw.page));
  const earlier = slicePage(data.earlier, readPage(raw.open));
  const entries = slicePage(data.entries, readPage(raw.list));
  const monthTotals = data.days.reduce(
    (sum, row) => ({ cash: sum.cash + row.cash - row.refund, topups: sum.topups + row.topups, deposited: sum.deposited + row.deposited, still: sum.still + Math.max(0, row.still) }),
    { cash: 0, topups: 0, deposited: 0, still: 0 },
  );
  const query = { shop: shop.code };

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
        text={`${shop.name}. Cash to deposit is till cash, minus cash refunds, minus cash moved into the petty box, minus deposits already recorded. Card sales never go into the drawer. The drawer and the petty box start at the shop’s first saved count; days before that count are not treated as cash still in hand. Expenses and staff till-cash rewards leave the petty box, not the drawer; the cash for them is the petty top-up taken from sales, and that top-up is deducted from the deposit. Card settled is the batch slip recorded for that day, or the terminal rows on the Daily Sales Report when no slip is recorded here.${data.feedTo ? ` Full days run through ${dayLabel(data.feedTo)}.` : ""}${data.saved ? ` Saved ${dayLabel(data.saved)}.` : ""} Deposits, petty top-ups, expenses, card batches and counts are entered below, and listed at the foot of the page. Punch the deposit and the Daily Sales Report in GTech as before.`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      <CashNotice flag={raw.saved ? "saved" : raw.e} />
      <CashEntryForm
        key={shop.code}
        action={addCashEntry}
        shops={shops}
        lockedCode={locked || null}
        defaultCode={shop.code}
        today={pktToday()}
        openDays={data.openDays}
        latestDay={data.latest?.date || ""}
      />
      <VoidEntryForm action={voidCashEntry} />
      {data.error ? <ReadMore text={`${data.error} This is not a zero balance.`} lines={2} className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10" /> : null}
      {data.needsGolive ? (
        <ReadMore text={`Since ${dayLabel("2026-09-15")} deposits, petty top-ups, and expenses stay closed until this shop saves its first count of the drawer and the petty box.`} lines={2} className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10" />
      ) : null}

      {data.waiting.length ? (
        <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
          Recorded for a day the till has no full figures for yet, so not in any day below until it has:{" "}
          {data.waiting.map((entry) => `${entry.type === "deposit" ? "deposit" : "petty top-up"} ${money(entry.amount)} for ${dayLabel(entry.date)} (${entry.id})`).join("; ")}.
          {data.waiting.some((entry) => entry.type === "deposit") ? " A deposit is dated by the sales day its cash came from. If it was for an earlier day, void it and record it again for that day." : ""}
        </p>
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
            <Tile label={data.petty.countedNow ? "Counted at the start" : "Left from last month"} value={money(data.petty.opening)} />
            <Tile label="Taken from sales" value={money(data.petty.topups)} />
            <Tile label="Expenses" value={money(data.petty.expenses)} />
          </div>
          <ReadMore
            text={`${monthLabel(data.month)}. Opening ${money(data.petty.opening)} + ${money(data.petty.topups)} from sales + ${money(data.petty.received)} received, not from sales − ${money(data.petty.expenses)} expenses${data.petty.banked ? ` − ${money(data.petty.banked)} deposited in the bank` : ""}${data.petty.corrections ? ` ${data.petty.corrections < 0 ? "−" : "+"} ${money(Math.abs(data.petty.corrections))} corrected by finance` : ""} = ${money(data.petty.balance)}. A month’s petty record closes 3 days after the month ends.`}
            lines={3}
            className="mt-3 text-sm text-muted-foreground"
          />
        </>
      ) : null}

      {data.rewards ? (
        <>
          <h2 className="mt-6 text-sm font-medium">Staff till-cash rewards and expenses, {monthLabel(data.month)}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Rewards earned" value={money(data.rewards.earned)} detail={`${data.rewards.earnedCount} ${data.rewards.earnedCount === 1 ? "purchase" : "purchases"}, from the commission ledger`} />
            <Tile label="Rewards paid" value={money(data.rewards.paid)} detail={`${data.rewards.paidCount} recorded here`} />
            <Tile label="Rewards still to pay" value={money(data.rewards.unpaid)} detail={data.rewards.unpaid > 0 ? "Record each as an expense, category reward" : "Nothing outstanding"} />
            <Tile label="Other expenses" value={money(data.entries.filter((entry) => entry.type === "expense" && entry.category !== "reward").reduce((sum, entry) => sum + entry.amount, 0))} detail={`${data.entries.filter((entry) => entry.type === "expense" && entry.category !== "reward").length} recorded this month`} />
          </div>
          <p className="mt-2 text-sm text-muted-foreground">Rewards are paid from the petty box. Earned is by the day of the sale; paid is by the day of the purchase the reward is for. Each payment and expense is listed under Entries below.</p>
        </>
      ) : null}

      <h2 className="mt-6 text-sm font-medium">Daily close count</h2>
      <ReadMore
        text={`${data.drawer == null ? "No count is saved, so there is no figure for what the drawer should hold." : `The drawer should hold ${money(data.drawer)}. The petty box should hold ${data.petty ? money(data.petty.balance) : "—"}.`}${data.lastCount ? ` Last count ${dayLabel(data.lastCount.date)}: drawer ${money(data.lastCount.drawer)}, box ${money(data.lastCount.petty)}.` : " No count is saved yet."}${data.lastCount?.variance ? ` The drawer count was ${data.lastCount.variance > 0 ? "over" : "short"} by ${money(Math.abs(data.lastCount.variance))} against the expected figure.` : ""}`}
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

      <h2 className="mt-6 text-sm font-medium">{monthLabel(data.month)}</h2>
      {days.total ? (
        <p className="mt-2 text-sm text-muted-foreground">
          This month: cash sales less refunds {money(monthTotals.cash)} − {money(monthTotals.topups)} taken into the petty box = {money(monthTotals.cash - monthTotals.topups)} to deposit. Recorded {money(monthTotals.deposited)}; still to deposit {money(data.monthStill)}{data.monthStill !== monthTotals.still ? " (a deposit recorded on a later day is counted against the earlier days still open)" : ""}. Petty expenses, staff till rewards included, are paid from the petty box, so they are shown for reference and not deducted again.
        </p>
      ) : null}
      {data.notFiled ? <p className="mt-2 text-sm text-amber-700">{data.notFiled} {data.notFiled === 1 ? "day has" : "days have"} sales and no Daily Sales Report yet.</p> : null}
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Day</TableHead>
              <TableHead className="text-right">Cash sales</TableHead>
              <TableHead className="text-right">Cash refunds</TableHead>
              <TableHead className="text-right">To petty box</TableHead>
              <TableHead className="text-right">Petty expenses</TableHead>
              <TableHead className="text-right">Expected deposit</TableHead>
              <TableHead className="text-right">Recorded</TableHead>
              <TableHead className="text-right">Still to deposit</TableHead>
              <TableHead className="text-right">Card sales</TableHead>
              <TableHead className="text-right">Card settled</TableHead>
              <TableHead>Daily Sales Report</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {days.rows.map((row) => (
              <TableRow key={row.date}>
                <TableCell>{dayLabel(row.date)}</TableCell>
                <TableCell className="text-right">{money(row.cash)}</TableCell>
                <TableCell className="text-right">{row.refund ? money(row.refund) : "—"}</TableCell>
                <TableCell className="text-right">{row.topups ? money(row.topups) : "—"}</TableCell>
                <TableCell className="text-right text-muted-foreground">{row.expenses ? money(row.expenses) : "—"}</TableCell>
                <TableCell className="text-right">{money(row.expected)}</TableCell>
                <TableCell className="text-right">{money(row.deposited)}</TableCell>
                <TableCell className={`text-right ${row.still > 0 ? "font-medium text-amber-700" : ""}`}>{money(row.still)}</TableCell>
                <TableCell className="text-right">{money(row.card)}</TableCell>
                <TableCell className={`text-right ${row.card > 0 && row.settled === 0 ? "font-medium text-amber-700" : ""}`}>{row.card > 0 || row.settled ? money(row.settled) : "—"}</TableCell>
                <TableCell>{row.net > 0 ? (row.filed ? "Punched" : "Not punched") : "—"}</TableCell>
              </TableRow>
            ))}
            {!days.total ? <TableRow><TableCell colSpan={11} className="text-muted-foreground">No full days in this month yet.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...days} href={(n) => pageHref("/outlets/cash", query, n)} />
      <h2 className="mt-6 text-sm font-medium">Entries, {monthLabel(data.month)}</h2>
      <p className="mt-1 text-sm text-muted-foreground">Every entry for this month or recorded in it, newest first. Use the entry number to void one recorded in error.</p>
      <CashEntriesTable entries={entries.rows} empty="Nothing recorded for this month yet." />
      <Pager {...entries} href={(n) => pageHref("/outlets/cash", query, n, "list")} />
      {data.legacy ? <ReadMore text={`The running cash on the Daily Sales Report is separate: ${money(data.legacy.net)} as of ${dayLabel(data.legacy.lastFiled)}. The figures above start from the first count recorded here.`} lines={2} className="mt-3 text-sm text-muted-foreground" /> : null}
    </Shell>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {detail ? <p className="mt-1 text-sm text-muted-foreground">{detail}</p> : null}
    </div>
  );
}
