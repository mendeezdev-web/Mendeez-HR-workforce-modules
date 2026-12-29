import { Info } from "@/components/info";
import { MAX_TIERS } from "@/lib/constants";
import type { CommissionTerritory, RmPayDoc, RmPayRow } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { payScope } from "@/lib/pay-scope";
import { saveRmPay } from "@/lib/actions/rm-pay";
import { readAppConfigRow } from "@/lib/live/app-config";
import { rmPayError } from "@/lib/rm-pay-form";
import { rmPayRows, rmTiersDiffer } from "@/lib/rm-pay";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { listClosedRegions } from "@/lib/records/commission-history";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";

const money = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function PayTable({ rows }: { rows: RmPayRow[] }) {
  return (
    <Card className="mt-2 py-0">
      <CardContent className="px-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Territory</TableHead>
            <TableHead>Manager</TableHead>
            <TableHead className="text-right">Net sales</TableHead>
            <TableHead className="text-right">Target</TableHead>
            <TableHead className="text-right">Achieved</TableHead>
            <TableHead className="text-right">Shops at gate</TableHead>
            <TableHead className="text-right">Pay (PKR)</TableHead>
            <TableHead>Why</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell>{r.label}</TableCell>
              <TableCell>{r.manager || "not set"}</TableCell>
              <TableCell className="text-right tabular-nums">{money.format(r.net)}</TableCell>
              <TableCell className="text-right tabular-nums">{money.format(r.target)}</TableCell>
              <TableCell className="text-right tabular-nums">{r.achievement == null ? "no target" : `${r.achievement}%`}</TableCell>
              <TableCell className="text-right tabular-nums">{r.shopsAtGate} of {r.shopsNeeded}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">{money.format(r.amount)}</TableCell>
              <TableCell className="text-muted-foreground">{r.why}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </CardContent>
    </Card>
  );
}

export const dynamic = "force-dynamic";

// The regional sales manager commission tiers. Finance only: the /finance layout checks the finance module, and this
// page does not show the amounts to anyone else.
export default async function RmPayPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("finance");
  // the finance screens are open to more people than pay is
  const pay = await payScope(email);
  if (!pay?.all) redirect("/read-only?why=pay");
  const q = await searchParams;

  let row: { value: RmPayDoc; updated_at: string; updated_by: string | null } | null = null;
  let loadError = "";
  try {
    row = await readAppConfigRow<RmPayDoc>("rm_pay");
  } catch {
    loadError = "The pay tiers could not be read from the database. The form is not shown, so nothing can be overwritten.";
  }

  // What the tiers pay: this month so far from the commission feed, and each closed month from its stored statement.
  let now: { month: string; asOf: string; rows: RmPayRow[] } | null = null;
  let nowError = "";
  if (row) {
    try {
      const feed = await getCommissionV2();
      now = { month: feed.month, asOf: feed.as_of, rows: rmPayRows(feed.regions as Record<string, CommissionTerritory> | null, row.value, feed.month) };
    } catch {
      nowError = "This month's sales could not be read, so the pay so far is not shown. The tiers below are not affected.";
    }
  }
  const closed = row ? ((await listClosedRegions()) ?? []).map((c) => ({ month: c.month, rows: rmPayRows(c.regions, row.value, c.month) })).filter((c) => c.rows.length) : [];
  const targets = row ? await readTargetsConfig().catch(() => null) : null;
  const inTargets = (targets?.commission_v2 as { regional?: { tiers_pct?: number[] } } | undefined)?.regional?.tiers_pct;
  const differ = row ? rmTiersDiffer(row.value, inTargets) : false;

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
      <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">Regional sales manager commission. A manager is paid the highest tier their achievement reaches. Finance pays it from the monthly close. Finance, HR, the retail head and the CEO see everyone; a regional manager sees their own territory on Commission.</Info></p>
      {row ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Last saved {new Date(row.updated_at).toLocaleString("en-GB", { timeZone: "Asia/Karachi" })} by {row.updated_by ?? "unknown"}.
        </p>
      ) : null}
      {q.ok ? <Alert variant="success" className="mt-3"><AlertDescription className="text-inherit">Saved.</AlertDescription></Alert> : null}
      {err ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{err}</AlertDescription></Alert> : null}
      {loadError ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{loadError}</AlertDescription></Alert> : null}

      {differ ? (
        <Alert variant="warning" className="mt-3">
          <AlertDescription className="text-inherit">
            The targets setting holds an older list of tier percentages ({(inTargets || []).join(", ")}). It is not used: the commission screens follow the tiers on this page.
          </AlertDescription>
        </Alert>
      ) : null}
      {nowError ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{nowError}</AlertDescription></Alert> : null}
      {now ? (
        <section className="mt-6">
          <h2 className="flex flex-wrap items-center gap-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">
            {now.month} so far <Badge variant="secondary">not final</Badge>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">Sales {now.asOf}. What each manager would be paid if the month ended at these numbers.</p>
          {now.rows.length ? <PayTable rows={now.rows} /> : <p className="mt-2 text-sm text-muted-foreground">No territories are set up for this month.</p>}
        </section>
      ) : null}
      {closed.map((c) => (
        <section key={c.month} className="mt-6">
          <h2 className="flex flex-wrap items-center gap-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">
            {c.month} <Badge>closed</Badge>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">From the month&apos;s final statement, at the tiers saved now.</p>
          <PayTable rows={c.rows} />
        </section>
      ))}

      {row ? <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">The tiers</h2> : null}
      {row ? (
        <form action={saveRmPay} className="mt-2">
          <Card>
            <CardContent className="grid gap-4">
              <input type="hidden" name="seen" value={row.updated_at} />

              <div className="grid gap-2 sm:max-w-xs">
                <Label htmlFor="from">Applies from (first day of the month)</Label>
                <Input id="from" name="from" type="date" required defaultValue={row.value.from ?? ""} />
              </div>

              <div>
                <p className="text-sm font-medium">Tiers</p>
                <p className="text-xs text-muted-foreground"><Info label="How this works">Achievement is the percentage of target reached. Leave both boxes blank to remove a tier. Up to {MAX_TIERS} tiers.</Info></p>
                <div className="mt-2">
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
            </CardContent>
          </Card>
        </form>
      ) : null}
    </Shell>
  );
}
