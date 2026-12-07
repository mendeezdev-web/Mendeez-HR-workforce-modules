import Link from "next/link";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import type { CashReconFlag } from "@/lib/finance/cash-recon";
import { getCashRecon, type CashRecon } from "@/lib/live/finance-cash-recon";
import { readFinanceControls } from "@/lib/live/finance-controls-config";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => (n < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(n)));

const FLAG: Record<CashReconFlag, { text: string; cls: string }> = {
  investigate: { text: "investigate", cls: "text-red-700 font-medium" },
  watch: { text: "watch", cls: "text-amber-700 font-medium" },
  ok: { text: "ok", cls: "text-emerald-700" },
  low_volume: { text: "low volume", cls: "text-muted-foreground" },
};

// Reconciliation: the same money from two sources. Cash collected at the till against cash banked, per shop, from the
// daily sales reports (GTech). Finance module only.
export default async function ReconPage() {
  const email = await requireModule("finance");
  const { controls } = await readFinanceControls();
  let data: CashRecon | null = null;
  let error = "";
  try {
    data = await getCashRecon();
  } catch {
    error = "GTech did not answer, so no figures are shown. Try again in a minute.";
  }
  const t = data?.totals;
  const rateCls = !t ? "" : t.deposit_pct < controls.unbanked.red_deposit_pct ? "text-red-700" : t.deposit_pct < controls.unbanked.amber_deposit_pct ? "text-amber-700" : "text-emerald-700";

  return (
    <Shell title="Finance: reconciliation" email={email}>
      <FinanceNav active="recon" />
      <p className="mt-3 text-sm text-muted-foreground">
        The same money from two independent sources. A gap is a mistake to chase or a leak to plug. It is not proof of loss until it has been
        checked against the bank statements.
      </p>

      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Cash banking: collected against banked</h2>
      {error ? <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {data && t ? (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            Last {data.window_days} days from each shop&apos;s daily sales report, read {data.generated} PKT. Banked = deposited in the bank +
            sent to head office + sent to the agency. Not banked = collected − banked − shop expenses. Shop flags: investigate under 50% banked,
            watch under 80%, low volume under Rs 50,000 collected.
          </p>
          <section className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Cash collected" value={money(t.cash_collected)} sub={`${t.stores_reporting} shops reporting`} />
            <Stat label="Banked" value={`${t.deposit_pct.toFixed(1)}%`} sub={`${money(t.banked)} of the cash collected`} cls={rateCls} />
            <Stat label="Not yet banked" value={money(t.unbanked)} sub={`${t.stores_investigate} shops to investigate`} />
            <Stat label="Cash sitting in shops" value={money(t.float_now)} sub="latest closing float per shop" />
          </section>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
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
          </div>
        </>
      ) : null}

      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Other checks</h2>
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
        <li className="text-muted-foreground">
          Not built yet: courier cash-on-delivery remittances (no remittance feed) and the e-commerce booking gap in GTech.
        </li>
      </ul>
    </Shell>
  );
}

function Stat({ label, value, sub, cls }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${cls ?? ""}`}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}
