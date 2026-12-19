import { Info } from "@/components/info";
import { GROUP_LABEL, PL_ERRORS } from "@/lib/constants";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getGlForMonth, glConfigured } from "@/lib/api/gl";
import { pktToday } from "@/lib/services/dates";
import { closedMonths, fyOf, isFy, lastClosed } from "@/lib/finance/fiscal";
import { plCaveat } from "@/lib/finance/pl-caveat";
import { fyTotal } from "@/lib/finance/fy-total";
import { bridgeRows } from "@/lib/finance/gst-bridge";
import { readBridge } from "@/lib/live/gst-bridge";
import { importOldGstBridge, saveGstBridge } from "@/lib/actions/gst-bridge";
import { SAVE_ERROR_TEXT } from "@/lib/finance/gst-bridge";
import { requireModule } from "@/lib/access";
import { buildPl } from "@/lib/finance-pl";
import { auditedFor, auditedYears } from "@/lib/finance-audited";
import { AUDITED_KEY } from "@/lib/constants";
import { readAppConfig } from "@/lib/live/app-config";
import type { PlView } from "@/lib/types";
import { readAuditedMonths } from "@/lib/live/finance-audited";
import { inputsFor } from "@/lib/records/finance-inputs";
import { saveFinanceInputs } from "@/lib/actions/finance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => (n < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(n)));
const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);

export default async function FinancePlPage({ searchParams }: { searchParams: Promise<{ e?: string; saved?: string; m?: string; fy?: string; gst?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;

  if (!glConfigured()) {
    return (
      <Shell title="Profit and loss" email={email}>
        <p className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">The ledger key is not set. Add GTECH_API_KEY to .env.local, then restart.</p>
      </Shell>
    );
  }

  const current = pktToday().slice(0, 7);
  const picked = q.m && /^\d{4}-(0[1-9]|1[0-2])$/.test(q.m) && q.m <= current ? q.m : current;
  const monthChoices = [current, ...lastClosed(current, 12)];
  const fyWanted = isFy(q.fy) ? q.fy : null;

  if (fyWanted) return <FyView email={email} fy={fyWanted} current={current} />;

  let gl: Awaited<ReturnType<typeof getGlForMonth>> | null = null;
  let error = "";
  try {
    gl = await getGlForMonth(picked);
  } catch {
    error = "The ledger did not answer. Try again in a moment.";
  }
  if (!gl) {
    return (
      <Shell title="Profit and loss" email={email}>
        <p className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{error}</p>
      </Shell>
    );
  }

  const month = gl.from.slice(6, 10) + "-" + gl.from.slice(0, 2);
  const typed = await inputsFor(month).catch(() => ({ inputGst: null, adjustment: null, note: "" }));
  const pl = buildPl(gl.pl, typed.adjustment);
  const audited = await readAuditedMonths().catch(() => []);
  const thisMonth = auditedFor(audited, month);
  const recent = audited.slice(-12).reverse();
  const caveat = plCaveat({ month, isCurrent: month === current, pl, audited });
  const years = auditedYears(await readAppConfig<unknown>(AUDITED_KEY).catch(() => null));
  const bridge = await readBridge().catch(() => null);
  const rows = bridgeRows(audited, bridge?.doc ?? { default_net_gst_ratio: 0.056, months: {} }, { [month]: pl.revenue });
  const lastAudited = audited.length ? audited[audited.length - 1].month : null;
  const gstMsg = q.gst === "saved" ? "Saved." : q.gst === "imported" ? "Brought across from the old dashboard. Months already typed here were kept." : q.gst === "changed" ? "Someone else saved at the same time. Look at the figures and save again." : q.gst === "old" ? "The old dashboard's file could not be read." : q.gst === "save" ? "It could not be saved. Try again." : q.gst === "month" || q.gst === "money" ? SAVE_ERROR_TEXT[q.gst] : "";

  return (
    <Shell title="Profit and loss" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text={`${gl.from} to ${gl.to}, as the ledger records it. Pre-close: the year-end entries are not in yet. The first figure is the ledger's revenue line, which is not the audited net sales (see the bridge below). Margins are on that revenue. The typed adjustment is entered below and is shown here on its own line.`}
      />

      <nav className="mt-3 flex flex-wrap gap-2 text-sm">
        {monthChoices.map((m) => (
          <Link key={m} href={m === current ? "/finance/pl" : `/finance/pl?m=${m}`} className={m === month ? "rounded-md bg-foreground px-2 py-1 text-background" : "rounded-md px-2 py-1 underline"}>{m}</Link>
        ))}
        <Link href={`/finance/pl?fy=${fyOf(current)}`} className="rounded-md px-2 py-1 font-medium underline">Year {fyOf(current)} so far</Link>
      </nav>

      {caveat.text ? (
        <p className={`mt-3 rounded-xl p-3 text-sm ring-1 ${caveat.level === "warn" ? "bg-amber-50 text-amber-900 ring-amber-300" : "bg-card ring-foreground/10"}`}>{caveat.text}</p>
      ) : null}

      <form action={saveFinanceInputs} className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 flex flex-wrap gap-3 items-end">
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="back" value="pl" />
        <label className="text-sm">
          <span className="block text-muted-foreground mb-1">Input GST for {month}</span>
          <Input name="inputGst" defaultValue={typed.inputGst ?? ""} className="w-40" />
        </label>
        <label className="text-sm">
          <span className="block text-muted-foreground mb-1">P&L adjustment</span>
          <Input name="adjustment" defaultValue={typed.adjustment ?? ""} className="w-40" />
        </label>
        <label className="text-sm">
          <span className="block text-muted-foreground mb-1">Note</span>
          <Input name="note" defaultValue={typed.note} className="w-64" />
        </label>
        <Button type="submit">Save</Button>
        {q.saved ? <p className="w-full text-sm text-emerald-700">Saved for {month}.</p> : null}
        {q.e ? <p className="w-full text-sm text-red-700">{PL_ERRORS}</p> : null}
      </form>

      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Ledger revenue (not net sales)" value={money(pl.revenue)} sub="audited net sales are in the bridge below" />
        <Stat label="Gross margin" value={pct(pl.grossMargin)} sub={money(pl.grossProfit)} />
        <Stat label="Operating profit" value={money(pl.operatingProfit)} />
        <Stat label="Net" value={money(pl.net)} sub={pl.netAfterAdjustment == null ? "no adjustment typed" : `after adjustment ${money(pl.netAfterAdjustment)}`} />
      </section>

      <div className="mt-4 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Line</TableHead>
              <TableHead>Group</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Of sales</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pl.rows.map((row) => (
              <TableRow key={row.label}>
                <TableCell>{row.label}</TableCell>
                <TableCell className="text-muted-foreground">{GROUP_LABEL[row.group]}</TableCell>
                <TableCell className="text-right tabular-nums">{money(row.amount)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(row.share)}</TableCell>
              </TableRow>
            ))}
            {!pl.rows.length ? (
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground">The ledger has no profit and loss lines for this month yet.</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <section className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
        <p>Sales {money(pl.revenue)} + other income {money(pl.otherIncome)} − cost of sales {money(pl.costOfSales)} − overheads {money(pl.opex)} = operating profit {money(pl.operatingProfit)}.</p>
        <p className="mt-1">Less financial cost {money(pl.financialCost)} and taxation {money(pl.taxation)} gives net {money(pl.net)}.</p>
      </section>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Audited, by month{" "}<Info>From Shoaib&apos;s management accounts, not the ledger. A blank cell means the accounts do not give that line for the month.</Info></h2>
      {thisMonth ? null : (
        <p className="mt-2 text-sm">The management accounts do not have {month} yet{lastAudited ? `; the latest month they cover is ${lastAudited}` : ""}.</p>
      )}
      {recent.length ? (
        <div className="mt-2 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Sale incl GST</TableHead>
                <TableHead className="text-right">Discount</TableHead>
                <TableHead className="text-right">Returns</TableHead>
                <TableHead className="text-right">Sales tax</TableHead>
                <TableHead className="text-right">Net sales</TableHead>
                <TableHead className="text-right">Gross margin</TableHead>
                <TableHead className="text-right">Operating profit</TableHead>
                <TableHead className="text-right">Net</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.map((r) => (
                <TableRow key={r.month}>
                  <TableCell>{r.month}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.saleInclGst == null ? "" : money(r.saleInclGst)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.discount == null ? "" : money(r.discount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.returns == null ? "" : money(r.returns)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.salesTax == null ? "" : money(r.salesTax)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.netSales == null ? "" : money(r.netSales)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(r.grossMargin)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.operatingProfit == null ? "" : money(r.operatingProfit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.net == null ? "" : money(r.net)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No audited months are stored yet. Upload the audited P&amp;L on the import page.</p>
      )}

      {years.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Audited, by financial year (July to June)</h2>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Year</TableHead>
                  <TableHead className="text-right">Net sales</TableHead>
                  <TableHead className="text-right">Cost of sales</TableHead>
                  <TableHead className="text-right">Gross profit</TableHead>
                  <TableHead className="text-right">Overheads</TableHead>
                  <TableHead className="text-right">Financial cost</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...years].reverse().map((y) => (
                  <TableRow key={y.fy}>
                    <TableCell>{y.fy}</TableCell>
                    {[y.netSales, y.costOfSales, y.grossProfit, y.opex, y.financialCost, y.net].map((v, i) => (
                      <TableCell key={i} className="text-right tabular-nums">{v == null ? "" : money(v)}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}

      <h2 id="bridge" className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">From sale including GST to net sales{" "}<Info>Audited net sales = sale including GST − output GST + input GST. Finance types the two GST figures for each month. The last two columns show how far the ledger&apos;s revenue is from the audited net sales; the last two columns test the idea that the ledger leaves out GST and the audited figure has it in: for May 2026 the ledger plus 18% GST is within 0.4% of the audited net sales. Confirm with Shoaib before relying on it.</Info></h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Sale incl GST</TableHead>
              <TableHead className="text-right">− Output GST</TableHead>
              <TableHead className="text-right">+ Input GST</TableHead>
              <TableHead className="text-right">= Net sales</TableHead>
              <TableHead className="text-right">Audited net sales</TableHead>
              <TableHead className="text-right">Check</TableHead>
              <TableHead className="text-right">Ledger revenue</TableHead>
              <TableHead className="text-right">Ledger − audited</TableHead>
              <TableHead className="text-right">Ledger + 18% GST</TableHead>
              <TableHead className="text-right">That − audited</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(0, 14).map((r) => (
              <TableRow key={r.month}>
                <TableCell>{r.month}</TableCell>
                {[r.saleInclGst, r.output, r.input, r.netSales, r.auditedNetSales].map((v, i) => (
                  <TableCell key={i} className="text-right tabular-nums">{v == null ? "" : money(v)}</TableCell>
                ))}
                <TableCell className={`text-right tabular-nums ${r.check != null && Math.abs(r.check) > 1000 ? "text-red-700" : ""}`}>{r.check == null ? "" : money(r.check)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.ledgerRevenue == null ? "" : money(r.ledgerRevenue)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.ledgerGap == null ? "" : money(r.ledgerGap)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.ledgerWithGst == null ? "" : money(r.ledgerWithGst)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.gstGap == null ? "" : money(r.gstGap)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">The ledger column is filled only for the month on show. A check that is not close to zero means the typed GST or the audited figures need a second look.</p>
      <form action={saveGstBridge} className="mt-3 flex flex-wrap items-end gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Month</span>
          <Input name="month" defaultValue={month} className="w-32" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Output GST</span>
          <Input name="output" defaultValue={bridge?.doc.months[month]?.output ?? ""} className="w-40" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Input GST</span>
          <Input name="input" defaultValue={bridge?.doc.months[month]?.input ?? ""} className="w-40" />
        </label>
        <Button type="submit">Save GST</Button>
        <Button type="submit" formAction={importOldGstBridge} variant="outline">Bring across from the old dashboard</Button>
        {gstMsg ? <p className="w-full text-sm">{gstMsg}</p> : null}
      </form>

      <p className="mt-6 flex flex-wrap gap-4 text-sm">
        <Link href="/finance/pl/inputs" className="underline">Monthly inputs</Link>
        <Link href="/finance/pl/import" className="underline">Upload audited accounts</Link>
        <Link href="/finance" className="underline">Back to Finance</Link>
      </p>
    </Shell>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

async function FyView({ email, fy, current }: { email: string; fy: string; current: string }) {
  const months = closedMonths(fy, current);
  const reads = await Promise.all(months.map((m) => withTimeout(getGlForMonth(m).then((g) => ({ m, pl: buildPl(g.pl, null) })).catch(() => null), 45000)));
  const ready = reads.filter((r): r is { m: string; pl: PlView } => !!r);
  const missing = months.filter((m) => !ready.some((r) => r.m === m));
  const total = fyTotal(ready.map((r) => r.pl));
  const audited = await readAuditedMonths().catch(() => []);
  const inAudit = ready.filter((r) => auditedFor(audited, r.m)).length;
  return (
    <Shell title="Profit and loss" email={email}>
      <p className="text-sm text-muted-foreground">Financial year {fy} (July to June): the closed months only, added up from the ledger. The month still open is left out. The ledger posts most cost of sales at month end, so closed months before the accounts are audited can still be overstated.</p>
      <nav className="mt-3 flex flex-wrap gap-2 text-sm">
        <Link href="/finance/pl" className="rounded-md px-2 py-1 underline">Back to this month</Link>
        {[fyOf(current), previousFy(fyOf(current))].map((f) => (
          <Link key={f} href={`/finance/pl?fy=${f}`} className={f === fy ? "rounded-md bg-foreground px-2 py-1 text-background" : "rounded-md px-2 py-1 underline"}>Year {f}</Link>
        ))}
      </nav>
      {!months.length ? <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">No month of {fy} has closed yet.</p> : null}
      {missing.length ? <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-300">Not read from the ledger yet: {missing.join(", ")}. Each month takes about 20 seconds the first time. Reload in a minute; the totals below leave these months out until then.</p> : null}
      {ready.length ? (
        <>
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Ledger revenue (not net sales)" value={money(total.revenue)} sub={`${ready.length} month${ready.length === 1 ? "" : "s"}`} />
            <Stat label="Gross margin" value={pct(total.grossMargin)} sub={money(total.grossProfit)} />
            <Stat label="Operating profit" value={money(total.operatingProfit)} />
            <Stat label="Net" value={money(total.net)} sub={`${inAudit} of these months have audited accounts`} />
          </section>
          <div className="mt-4 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Ledger revenue</TableHead>
                  <TableHead className="text-right">Cost of sales</TableHead>
                  <TableHead className="text-right">Overheads</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                  <TableHead className="text-right">Audited net</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ready.map((r) => (
                  <TableRow key={r.m}>
                    <TableCell><Link href={`/finance/pl?m=${r.m}`} className="underline">{r.m}</Link></TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.pl.revenue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.pl.costOfSales)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.pl.opex)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.pl.net)}</TableCell>
                    <TableCell className="text-right tabular-nums">{auditedFor(audited, r.m)?.net == null ? "" : money(auditedFor(audited, r.m)!.net as number)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
    </Shell>
  );
}

function previousFy(fy: string) {
  const y = Number(fy.slice(0, 4)) - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
