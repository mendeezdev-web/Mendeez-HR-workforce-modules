import { Info } from "@/components/info";
import { GROUP_LABEL } from "@/lib/constants";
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
import { getOpenSales } from "@/lib/live/open-sales";
import { importOldGstBridge, saveGstBridge } from "@/lib/actions/gst-bridge";
import { SAVE_ERROR_TEXT } from "@/lib/finance/gst-bridge";
import { requireModule } from "@/lib/access";
import { buildPl } from "@/lib/finance-pl";
import { auditedFor, auditedYears } from "@/lib/finance-audited";
import { AUDITED_KEY, NO_FINANCE_INPUTS } from "@/lib/constants";
import { LedgerWarning } from "@/components/ledger-warning";
import { ProfitAdjustment } from "@/components/profit-adjustment";
import { readAppConfig } from "@/lib/live/app-config";
import type { PlView } from "@/lib/types";
import { readAuditedMonths } from "@/lib/live/finance-audited";
import { inputsFor } from "@/lib/records/finance-inputs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { LinkTabs } from "@/components/link-tabs";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => (n < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(n)));
const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);

export default async function FinancePlPage({ searchParams }: { searchParams: Promise<{ m?: string; fy?: string; gst?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;

  if (!glConfigured()) {
    return (
      <Shell title="Profit and loss" email={email}>
        <Card><CardContent>The ledger key is not set. Add GTECH_API_KEY to .env.local, then restart.</CardContent></Card>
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
        <Card><CardContent>{error}</CardContent></Card>
      </Shell>
    );
  }

  const month = gl.from.slice(6, 10) + "-" + gl.from.slice(0, 2);
  const typed = await inputsFor(month).catch(() => NO_FINANCE_INPUTS);
  const pl = buildPl(gl.pl, typed.adjustment);
  const audited = await readAuditedMonths().catch(() => []);
  const thisMonth = auditedFor(audited, month);
  const recent = audited.slice(-12).reverse();
  const caveat = plCaveat({ month, isCurrent: month === current, pl, audited });
  const years = auditedYears(await readAppConfig<unknown>(AUDITED_KEY).catch(() => null));
  const bridge = await readBridge().catch(() => null);
  // without the accounts nobody can say which months are open, so nothing is estimated
  const openSales = audited.length ? await getOpenSales().catch(() => null) : {};
  const rows = bridge ? bridgeRows(audited, bridge.doc, { [month]: pl.revenue }, openSales ?? {}) : [];
  const inBridge = bridge?.doc.months[month];
  // input GST typed on the form this page used to have: offered here until finance saves the month in the bridge
  const earlierInput = !inBridge && typed.inputGst != null ? typed.inputGst : null;
  const lastAudited = audited.length ? audited[audited.length - 1].month : null;
  const gstMsg = q.gst === "saved" ? "Saved." : q.gst === "imported" ? "Brought across from the old dashboard. Months already typed here were kept." : q.gst === "changed" ? "Someone else saved at the same time. Look at the figures and save again." : q.gst === "old" ? "The old dashboard's file could not be read." : q.gst === "save" ? "It could not be saved. Try again." : q.gst === "month" || q.gst === "money" ? SAVE_ERROR_TEXT[q.gst] : "";

  return (
    <Shell title="Profit and loss" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text={`${gl.from} to ${gl.to}, as the ledger records it. The first figure is the ledger's revenue line, which is not the audited net sales (see the bridge below). Margins are on that revenue. The CEO's adjustment is shown on its own line.`}
      />

      {/* many months wrap on to more lines, so the tab strip must grow with them */}
      <LinkTabs
        label="Profit and loss months"
        className="mt-3"
        items={[
          ...monthChoices.map((m) => ({ href: m === current ? "/finance/pl" : `/finance/pl?m=${m}`, label: m, current: m === month })),
          { href: `/finance/pl?fy=${fyOf(current)}`, label: `Year ${fyOf(current)} so far`, current: false },
        ]}
      />

      <LedgerWarning more={caveat.text} />

      <div className="mt-4"><ProfitAdjustment email={email} month={month} typed={typed} back="inputs" /></div>

      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Ledger revenue (not net sales)" value={money(pl.revenue)} sub="audited net sales are in the bridge below" />
        <Stat label="Gross margin before close" value={pct(pl.grossMargin)} sub={money(pl.grossProfit)} />
        <Stat label="Operating profit before close" value={money(pl.operatingProfit)} />
        <Stat label="Net before month-end close" value={money(pl.net)} sub={pl.netAfterAdjustment == null ? "no adjustment typed" : `after adjustment ${money(pl.netAfterAdjustment)}`} />
      </section>

      <Card className="mt-4 py-0">
        <CardContent className="px-0">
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
        </CardContent>
      </Card>

      <section className="mt-4">
        <Card>
          <CardContent>
            <p>Sales {money(pl.revenue)} + other income {money(pl.otherIncome)} − cost of sales {money(pl.costOfSales)} − overheads {money(pl.opex)} = operating profit {money(pl.operatingProfit)}.</p>
            <p className="mt-1">Less financial cost {money(pl.financialCost)} and taxation {money(pl.taxation)} gives net before month-end close {money(pl.net)}.</p>
          </CardContent>
        </Card>
      </section>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Audited, by month{" "}<Info>From Shoaib&apos;s management accounts, not the ledger. A blank cell means the accounts do not give that line for the month.</Info></h2>
      {thisMonth ? null : (
        <p className="mt-2 text-sm">The management accounts do not have {month} yet{lastAudited ? `; the latest month they cover is ${lastAudited}` : ""}.</p>
      )}
      {recent.length ? (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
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
          </CardContent>
        </Card>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No audited months are stored yet. Upload the audited P&amp;L on the import page.</p>
      )}

      {years.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Audited, by financial year (July to June)</h2>
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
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
            </CardContent>
          </Card>
        </>
      ) : null}

      <h2 id="bridge" className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">From sale including GST to net sales{" "}<Info>Audited net sales = sale including GST − output GST + input GST. Finance types the two GST figures for each month, here and nowhere else. A month without audited accounts uses GTech&apos;s own sale; until its GST is typed, net sales are that sale less the saved share for GST and are marked estimate. The last columns show how far the ledger&apos;s revenue is from the audited net sales; the last two columns test the idea that the ledger leaves out GST and the audited figure has it in: for May 2026 the ledger plus 18% GST is within 0.4% of the audited net sales. Confirm with Shoaib before relying on it.</Info></h2>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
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
                <TableCell>{r.month}{r.open ? <span className="block text-xs text-muted-foreground">not closed</span> : null}</TableCell>
                {[r.saleInclGst, r.output, r.input, r.netSales, r.auditedNetSales].map((v, i) => (
                  <TableCell key={i} className="text-right tabular-nums">{v == null ? "" : money(v)}{i === 3 && r.estimate ? <span className="block text-xs text-amber-700">estimate</span> : null}</TableCell>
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
        </CardContent>
      </Card>
      {bridge == null ? <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">The typed GST could not be read. Nothing is shown rather than an estimate.</AlertDescription></Alert> : null}
      {openSales == null ? <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">GTech did not answer, so the months that are not closed have no sale and no estimate.</AlertDescription></Alert> : null}
      {bridge && rows.some((r) => r.estimate) ? <p className="mt-2 text-xs text-muted-foreground">Estimate: the sale less {(bridge.doc.default_net_gst_ratio * 100).toFixed(1)}%, the saved share for GST. It goes away when finance types the month&apos;s GST.</p> : null}
      <p className="mt-2 text-xs text-muted-foreground">The ledger column is filled only for the month on show. A check that is not close to zero means the typed GST or the audited figures need a second look.</p>
      <form action={saveGstBridge} className="mt-3">
        <Card>
          <CardContent className="flex flex-wrap items-end gap-3">
            <Label className="grid justify-items-start gap-1 leading-normal font-normal">
              <span className="text-muted-foreground">Month</span>
              <Input name="month" defaultValue={month} className="w-32" />
            </Label>
            <Label className="grid justify-items-start gap-1 leading-normal font-normal">
              <span className="text-muted-foreground">Output GST</span>
              <Input name="output" defaultValue={inBridge?.output ?? ""} className="w-40" />
            </Label>
            <Label className="grid justify-items-start gap-1 leading-normal font-normal">
              <span className="text-muted-foreground">Input GST</span>
              <Input name="input" defaultValue={inBridge?.input ?? earlierInput ?? ""} className="w-40" />
            </Label>
            <Button type="submit">Save GST</Button>
            <Button type="submit" formAction={importOldGstBridge} variant="outline">Bring across from the old dashboard</Button>
            {earlierInput != null ? <p className="w-full text-sm text-amber-700">Input GST of {money(earlierInput)} was typed for {month} on the old form and is not in this table yet. Add the output GST and save.</p> : null}
            {gstMsg ? <p className="w-full text-sm">{gstMsg}</p> : null}
          </CardContent>
        </Card>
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
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
        {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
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
      <LinkTabs
        label="Financial years"
        className="mt-3"
        items={[
          { href: "/finance/pl", label: "Back to this month", current: false },
          ...[fyOf(current), previousFy(fyOf(current))].map((f) => ({ href: `/finance/pl?fy=${f}`, label: `Year ${f}`, current: f === fy })),
        ]}
      />
      <LedgerWarning more="Where a month has audited accounts, their net is in the last column." />
      {!months.length ? <Card className="mt-4"><CardContent>No month of {fy} has closed yet.</CardContent></Card> : null}
      {missing.length ? <Alert variant="warning" className="mt-3"><AlertDescription className="text-inherit">Not read from the ledger yet: {missing.join(", ")}. Each month takes about 20 seconds the first time. Reload in a minute; the totals below leave these months out until then.</AlertDescription></Alert> : null}
      {ready.length ? (
        <>
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Ledger revenue (not net sales)" value={money(total.revenue)} sub={`${ready.length} month${ready.length === 1 ? "" : "s"}`} />
            <Stat label="Gross margin before close" value={pct(total.grossMargin)} sub={money(total.grossProfit)} />
            <Stat label="Operating profit before close" value={money(total.operatingProfit)} />
            <Stat label="Net before month-end close" value={money(total.net)} sub={`${inAudit} of these months have audited accounts`} />
          </section>
          <Card className="mt-4 py-0">
            <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Ledger revenue</TableHead>
                  <TableHead className="text-right">Cost of sales</TableHead>
                  <TableHead className="text-right">Overheads</TableHead>
                  <TableHead className="text-right">Net before close</TableHead>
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
            </CardContent>
          </Card>
        </>
      ) : null}
    </Shell>
  );
}

function previousFy(fy: string) {
  const y = Number(fy.slice(0, 4)) - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
