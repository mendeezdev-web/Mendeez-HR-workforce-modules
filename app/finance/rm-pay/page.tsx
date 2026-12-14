import { Info } from "@/components/info";
import { MAX_TIERS } from "@/lib/constants";
import type { RmPayDoc } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { saveRmPay } from "@/lib/actions/rm-pay";
import { readAppConfigRow } from "@/lib/live/app-config";
import { rmPayError } from "@/lib/rm-pay-form";

export const dynamic = "force-dynamic";

// The regional sales manager commission tiers. Finance only: the /finance layout checks the finance module, and this
// page does not show the amounts to anyone else.
export default async function RmPayPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;

  let row: { value: RmPayDoc; updated_at: string; updated_by: string | null } | null = null;
  let loadError = "";
  try {
    row = await readAppConfigRow<RmPayDoc>("rm_pay");
  } catch {
    loadError = "The pay tiers could not be read from the database. The form is not shown, so nothing can be overwritten.";
  }

  const tiers = [...(row?.value.tiers ?? [])].sort((a, b) => b.min_achievement_pct - a.min_achievement_pct);
  // The existing tiers, then blank rows for new ones, up to the limit.
  const rows: { min: string; amount: string }[] = [
    ...tiers.map((t) => ({ min: String(t.min_achievement_pct), amount: String(t.amount) })),
    ...Array.from({ length: Math.max(0, Math.min(3, MAX_TIERS - tiers.length)) }, () => ({ min: "", amount: "" })),
  ];
  const err = rmPayError(q.e);

  return (
    <Shell title="RM pay tiers" email={email}>
      <p className="mt-2 text-sm">
        <Link href="/finance" className="underline">Back to finance</Link>
      </p>
      <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">Regional sales manager commission. A manager is paid the highest tier their achievement reaches. Finance pays it from the monthly close. Only the finance screens show these figures.</Info></p>
      {row ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Last saved {new Date(row.updated_at).toLocaleString("en-GB", { timeZone: "Asia/Karachi" })} by {row.updated_by ?? "unknown"}.
        </p>
      ) : null}
      {q.ok ? <p className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Saved.</p> : null}
      {err ? <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p> : null}
      {loadError ? <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{loadError}</p> : null}

      {row ? (
        <form action={saveRmPay} className="mt-4 grid gap-4 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
          <input type="hidden" name="seen" value={row.updated_at} />

          <div className="grid gap-2 sm:max-w-xs">
            <Label htmlFor="from">Applies from (first day of the month)</Label>
            <Input id="from" name="from" type="date" required defaultValue={row.value.from ?? ""} />
          </div>

          <div>
            <p className="text-sm font-medium">Tiers</p>
            <p className="text-xs text-muted-foreground"><Info label="How this works">Achievement is the percentage of target reached. Leave both boxes blank to remove a tier. Up to {MAX_TIERS} tiers.</Info></p>
            <div className="mt-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Achievement from (%)</TableHead>
                    <TableHead>Pay (PKR)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell>
                        <Input name="min_achievement_pct" inputMode="numeric" defaultValue={r.min} aria-label={`Tier ${i + 1} achievement`} className="max-w-32" />
                      </TableCell>
                      <TableCell>
                        <Input name="amount" inputMode="numeric" defaultValue={r.amount} aria-label={`Tier ${i + 1} amount`} className="max-w-40" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          <div>
            <Button type="submit">Save tiers</Button>
          </div>
        </form>
      ) : null}
    </Shell>
  );
}
