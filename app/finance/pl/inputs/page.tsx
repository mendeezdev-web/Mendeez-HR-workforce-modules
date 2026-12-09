import type { AuditedMonth } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveFinanceInputs } from "@/lib/actions/finance";
import { requireModule } from "@/lib/access";
import { auditedFor } from "@/lib/finance-audited";
import { readAuditedMonths } from "@/lib/live/finance-audited";
import { inputsFor } from "@/lib/records/finance-inputs";
import { pktToday } from "@/lib/services/dates";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => (n < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(n)));

const ERRORS: Record<string, string> = {
  "1": "Enter the GST and the adjustment as whole rupees, or leave them blank.",
};

export default async function MonthlyInputsPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; saved?: string; e?: string }>;
}) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(q.m ?? "") ? (q.m as string) : pktToday().slice(0, 7);
  const typed = await inputsFor(month).catch(() => ({ inputGst: null, adjustment: null, note: "" }));
  const audited: AuditedMonth | null = auditedFor(await readAuditedMonths().catch(() => []), month);

  return (
    <Shell title="Profit and loss" email={email}>
      <form method="get" className="mt-4 flex flex-wrap items-end gap-3 text-sm">
        <label>
          <span className="block text-muted-foreground mb-1">Month</span>
          <Input type="month" name="m" defaultValue={month} className="w-48" />
        </label>
        <Button type="submit" variant="outline">Open month</Button>
      </form>

      <form action={saveFinanceInputs} className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 grid gap-4 max-w-xl">
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="back" value="inputs" />
        <p className="text-sm text-muted-foreground">Typed figures for {month}. Leave a field blank if it is not known; blank is shown as blank, never as zero.</p>
        <label className="text-sm">
          <span className="block text-muted-foreground mb-1">Input GST (Rs)</span>
          <Input name="inputGst" inputMode="numeric" defaultValue={typed.inputGst ?? ""} />
        </label>
        <label className="text-sm">
          <span className="block text-muted-foreground mb-1">P&amp;L adjustment (Rs)</span>
          <Input name="adjustment" inputMode="numeric" defaultValue={typed.adjustment ?? ""} />
        </label>
        <label className="text-sm">
          <span className="block text-muted-foreground mb-1">Note (240 characters at most)</span>
          <Input name="note" maxLength={240} defaultValue={typed.note} />
        </label>
        <div>
          <Button type="submit">Save for {month}</Button>
        </div>
        {q.saved ? <p className="text-sm text-emerald-700">Saved for {q.saved}.</p> : null}
        {q.e ? <p className="text-sm text-red-700">{ERRORS[q.e] ?? ERRORS["1"]}</p> : null}
      </form>

      <section className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10 max-w-xl">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">For reference: audited figures for {month}</p>
        {audited ? (
          <ul className="mt-2 space-y-1">
            <li>Net sales: {audited.netSales == null ? "blank in the accounts" : money(audited.netSales)}</li>
            <li>Operating profit: {audited.operatingProfit == null ? "blank in the accounts" : money(audited.operatingProfit)}</li>
            <li>Net: {audited.net == null ? "blank in the accounts" : money(audited.net)}</li>
          </ul>
        ) : (
          <p className="mt-2 text-muted-foreground">The management accounts do not have {month}.</p>
        )}
      </section>

      <p className="mt-6 text-sm">
        <Link href="/finance/pl" className="underline">Back to Profit and loss</Link>
      </p>
    </Shell>
  );
}
