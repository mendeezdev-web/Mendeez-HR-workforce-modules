import Link from "next/link";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { requireModule } from "@/lib/access";
import { buildPl, type PlGroup } from "@/lib/finance-pl";
import { inputsFor } from "@/lib/records/finance-inputs";

export const dynamic = "force-dynamic";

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

export default async function FinancePlPage() {
  const email = await requireModule("finance");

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

  return (
    <Shell title="Profit and loss" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text={`${gl.from} to ${gl.to}, as the ledger records it. Pre-close: the year-end entries are not in yet. Sales are the ledger's revenue line. Margins are on that revenue. The typed adjustment is entered on the Finance screen and is shown here on its own line.`}
      />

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

      <p className="mt-6 text-sm">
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
