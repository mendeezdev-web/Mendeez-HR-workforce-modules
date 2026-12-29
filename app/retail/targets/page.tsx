import { TARGETS_TARGETS_ERRORS } from "@/lib/constants";
import type { TargetsMonthRow, TargetsTargetsDoc } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { LinkTabs } from "@/components/link-tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { canOpen, person, requireModule } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { isCeoApprover } from "@/lib/powers";
import { saveMonthTargets } from "@/lib/actions/month-targets";
import { pakistanNow } from "@/lib/cron/promote-month";
import { readAppConfigRow } from "@/lib/live/app-config";
import { getRetailRoster, monthLabel } from "@/lib/live/retail-roster";
import { canSetMonthTargets, equalShare, monthTargetsWindow } from "@/lib/month-targets";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function errorText(code: string | undefined, map: Record<string, string>) {
  if (!code) return "";
  if (code.startsWith("amount:")) return `The target for ${map[code.slice(7)] ?? code.slice(7)} must be a whole number of rupees. Nothing was saved.`;
  return TARGETS_TARGETS_ERRORS[code] ?? "";
}

export default async function MonthTargetsPage({ searchParams }: { searchParams: Promise<{ month?: string; e?: string; ok?: string }> }) {
  const email = await requireModule("retail");
  const q = await searchParams;
  const allowed = canSetMonthTargets(canOpen(email, "ceo"), person(email)?.role, await scopedCodes(email));
  const now = pakistanNow(new Date()).month;
  const window = monthTargetsWindow(now);
  const month = q.month && window.includes(q.month) ? q.month : now;

  if (!allowed) {
    return (
      <Shell title="Month targets" email={email}>
        <Card className="mt-4">
          <CardContent>Shop targets are set by head office. Ask the retail manager or the CEO to set this month&apos;s target.</CardContent>
        </Card>
      </Shell>
    );
  }

  let doc: TargetsTargetsDoc = {};
  let readError = "";
  try {
    doc = (await readAppConfigRow<TargetsTargetsDoc>("targets"))?.value ?? {};
  } catch {
    readError = "The targets could not be read. Reload in a minute.";
  }
  const map = doc.store_map ?? {};
  const months = doc.months ?? {};
  const row = months[month];
  const earlier = Object.keys(months).filter((k) => /^\d{4}-\d{2}$/.test(k) && k < month).sort().pop() ?? "";
  const before = earlier ? months[earlier] : undefined;
  const targetOf = (m: TargetsMonthRow | undefined, code: string) => Number(m?.retail?.stores?.find((s) => s.code === code)?.target) || 0;

  // The sellers each shop has on this month's roster (or the latest saved one), for the equal split preview.
  const sellers = new Map<string, string[]>();
  try {
    const roster = await getRetailRoster(month);
    if (roster.month === month) for (const shop of roster.shops) sellers.set(shop.code, shop.sellers.map((p) => p.name));
  } catch {
    // The preview is left out when the roster cannot be read; saving does not need it.
  }

  const proposal = doc.proposed?.[month];
  const approves = isCeoApprover(email);
  const flag = q.ok === "proposed" ? `Sent to Ata for ${monthLabel(month)}. The shops see no change until Ata approves.` : q.ok ? `Saved the targets for ${monthLabel(month)}. My Outlet, the roster split and commission use them now.` : errorText(q.e, map);
  const codes = Object.keys(map);

  return (
    <Shell title="Month targets" email={email}>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={3}
        text="Type each shop's target for the month. Only Ata approves targets: your numbers wait for Ata, and nothing changes in the shops until then. Once approved they count everywhere: My Outlet, the team targets and commission. Each shop's target is split equally over the sellers on that month's roster; the manager has no personal target. To move or remove someone, change the roster first. A blank shop keeps the target it has. An approved target for this month takes effect at once; a coming month waits until the 1st."
      />
      <p className="mt-2 text-sm">
        <Link href={`/retail/roster?month=${month}`} className="underline underline-offset-2">Open the roster for {monthLabel(month)}</Link>
      </p>
      {flag ? (
        <Alert variant={q.ok ? "success" : "error"} className="mt-4">
          <AlertDescription className="text-inherit">{flag}</AlertDescription>
        </Alert>
      ) : null}
      {readError ? (
        <Card className="mt-4">
          <CardContent>{readError}</CardContent>
        </Card>
      ) : null}

      <LinkTabs
        label="Month"
        items={window.map((m) => ({ href: `/retail/targets?month=${m}`, label: monthLabel(m), current: m === month }))}
      />

      <p className="mt-4 text-sm text-muted-foreground">
        {row
          ? `${monthLabel(month)} is ${row.status ?? "set"}: retail Rs ${num.format(Number(row.retail?.total) || 0)}${row.applied_at ? ` on ${row.applied_at}` : ""}. ${row.approved ? `Approved${row.approved_by ? ` by ${row.approved_by}` : ""}.` : "Not approved, so nobody is measured on it."}`
          : `No targets are saved for ${monthLabel(month)} yet.${earlier ? ` The last month with targets is ${monthLabel(earlier)}.` : ""}`}
      </p>

      {proposal ? (
        <Alert variant="warning" className="mt-3">
          <AlertDescription className="text-inherit">
            Waiting for Ata: {Object.keys(proposal.stores).length} {Object.keys(proposal.stores).length === 1 ? "shop" : "shops"}{proposal.ecom ? " and e-com" : ""}, last sent by {proposal.by} on {proposal.at}. Reason: {proposal.reason} The boxes below show the numbers sent.
          </AlertDescription>
        </Alert>
      ) : null}

      {!readError && codes.length ? (
        <form action={saveMonthTargets} className="mt-4 grid gap-4">
          <input type="hidden" name="month" value={month} />
          <Card className="py-0"><CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  <TableHead className="text-right">{earlier ? monthLabel(earlier) : "Before"}</TableHead>
                  <TableHead>Target for {monthLabel(month)} (Rs)</TableHead>
                  <TableHead>Sellers on the roster</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {codes.map((code) => {
                  const current = proposal?.stores[code]?.target || targetOf(row, code);
                  const people = sellers.get(code) ?? [];
                  return (
                    <TableRow key={code}>
                      <TableCell>{map[code]}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{targetOf(before, code) ? num.format(targetOf(before, code)) : "—"}</TableCell>
                      <TableCell>
                        <Input name={`store.${code}`} inputMode="numeric" defaultValue={current ? String(current) : ""} aria-label={`Target for ${map[code]}`} className="w-40" />
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {people.length
                          ? `${people.join(", ")}${current ? ` · Rs ${num.format(equalShare(current, people.length))} each` : ""}`
                          : "No sellers on the roster"}
                      </TableCell>
                    </TableRow>
                  );
                })}
                <TableRow>
                  <TableCell>E-com</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{Number(before?.ecom?.target) ? num.format(Number(before?.ecom?.target)) : "—"}</TableCell>
                  <TableCell>
                    <Input name="ecom" inputMode="numeric" defaultValue={String(proposal?.ecom?.target || Number(row?.ecom?.target) || "")} aria-label="E-com target" className="w-40" />
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">Blank keeps the e-com target as it is.</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent></Card>
          <div className="grid gap-2">
            <Label htmlFor="note">{approves ? "Note (optional)" : "Why these numbers"}</Label>
            <Textarea id="note" name="note" rows={2} maxLength={1000} required={!approves} className="field-sizing-fixed" />
          </div>
          <div>
            <Button type="submit">{approves ? `Save targets for ${monthLabel(month)}` : `Send ${monthLabel(month)} to Ata`}</Button>
          </div>
        </form>
      ) : null}
    </Shell>
  );
}
