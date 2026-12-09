import type { PlGroup } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { requireModule } from "@/lib/access";
import { buildPl } from "@/lib/finance-pl";
import { auditedFor } from "@/lib/finance-audited";
import { readAuditedMonths } from "@/lib/live/finance-audited";
import { inputsFor } from "@/lib/records/finance-inputs";
import { saveFinanceInputs } from "@/lib/actions/finance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const dynamic = "force-dynamic";

const PL_ERRORS = "Enter the GST and the adjustment as whole rupees, or leave them blank.";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => (n < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(n)));
const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);

const GROUP_LABEL: Record<PlGroup, string> = {
  revenue: "Sales",
  other: "Other income",
  cogs: "Cost of sales",
  opex: "Overheads",
  below: "Below operating profit",
};

export default async function FinancePlPage({ searchParams }: { searchParams: Promise<{ e?: string; saved?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;

  if (!glConfigured()) {
    return (
      <Shell title="Profit and loss" email={email}>
        <p className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">The ledger key is not set. Add GTECH_API_KEY to .env.local, then restart.</p>
      </Shell>
    );
  }

  let gl: Awaited<ReturnType<typeof getGlMonth>> | null = null;
  let error = "";
  try {
    gl = await getGlMonth();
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

  return (
    <Shell title="Profit and loss" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text={`${gl.from} to ${gl.to}, as the ledger records it. Pre-close: the year-end entries are not in yet. Sales are the ledger's revenue line. Margins are on that revenue. The typed adjustment is entered below and is shown here on its own line.`}
      />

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
        <Stat label="Sales" value={money(pl.revenue)} />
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

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Audited, by month</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        From Shoaib&apos;s management accounts, not the ledger. A blank cell means the accounts do not give that line for the month.
      </p>
      {thisMonth ? null : (
        <p className="mt-2 text-sm">The management accounts do not have {month} yet.</p>
      )}
      {recent.length ? (
        <div className="mt-2 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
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
