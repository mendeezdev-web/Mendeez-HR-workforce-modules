import Link from "next/link";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { canOpen, person } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { saveMonthTargets } from "@/lib/actions/month-targets";
import { pakistanNow } from "@/lib/cron/promote-month";
import { readAppConfigRow } from "@/lib/live/app-config";
import { getRetailRoster, monthLabel } from "@/lib/live/retail-roster";
import { canSetMonthTargets, equalShare, monthTargetsWindow } from "@/lib/month-targets";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

type StoreRow = { code: string; name?: string; target?: number };
type MonthRow = { status?: string; approved_by?: string; applied_at?: string; source?: string; retail?: { total?: number; stores?: StoreRow[] }; ecom?: { target?: number } };
type Doc = { store_map?: Record<string, string>; months?: Record<string, MonthRow> };

const ERRORS: Record<string, string> = {
  month: "Targets can be set for this month and the next two only.",
  read: "The targets could not be read, so nothing was saved. Try again in a minute.",
  ecom: "The e-com target must be a whole number of rupees, or blank.",
  empty: "Enter a target for at least one shop.",
  apply: "The targets could not be applied. Nothing was saved.",
  save: "The save failed. Nothing was changed. Try again.",
  changed: "Someone saved the targets after you opened this page. Nothing was saved. Reload and check the numbers.",
};

function errorText(code: string | undefined, map: Record<string, string>) {
  if (!code) return "";
  if (code.startsWith("amount:")) return `The target for ${map[code.slice(7)] ?? code.slice(7)} must be a whole number of rupees. Nothing was saved.`;
  return ERRORS[code] ?? "";
}

export default async function MonthTargetsPage({ searchParams }: { searchParams: Promise<{ month?: string; e?: string; ok?: string }> }) {
  const email = await requireUser();
  const q = await searchParams;
  const allowed = canSetMonthTargets(canOpen(email, "ceo"), person(email)?.role, await scopedCodes(email));
  const now = pakistanNow(new Date()).month;
  const window = monthTargetsWindow(now);
  const month = q.month && window.includes(q.month) ? q.month : now;

  if (!allowed) {
    return (
      <Shell title="Month targets" email={email}>
        <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">Shop targets are set by head office. Ask the retail manager or the CEO to set this month&apos;s target.</p>
      </Shell>
    );
  }

  let doc: Doc = {};
  let readError = "";
  try {
    doc = (await readAppConfigRow<Doc>("targets"))?.value ?? {};
  } catch {
    readError = "The targets could not be read. Reload in a minute.";
  }
  const map = doc.store_map ?? {};
  const months = doc.months ?? {};
  const row = months[month];
  const earlier = Object.keys(months).filter((k) => /^\d{4}-\d{2}$/.test(k) && k < month).sort().pop() ?? "";
  const before = earlier ? months[earlier] : undefined;
  const targetOf = (m: MonthRow | undefined, code: string) => Number(m?.retail?.stores?.find((s) => s.code === code)?.target) || 0;

  // The sellers each shop has on this month's roster (or the latest saved one), for the equal split preview.
  const sellers = new Map<string, string[]>();
  try {
    const roster = await getRetailRoster(month);
    if (roster.month === month) for (const shop of roster.shops) sellers.set(shop.code, shop.sellers.map((p) => p.name));
  } catch {
    // The preview is left out when the roster cannot be read; saving does not need it.
  }

  const flag = q.ok ? `Saved the targets for ${monthLabel(month)}. My Outlet, the roster split and commission use them now.` : errorText(q.e, map);
  const codes = Object.keys(map);

  return (
    <Shell title="Month targets" email={email}>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={3}
        text="Type each shop's target for the month. Saving makes it the month's target everywhere: My Outlet, the team targets and commission. Each shop's target is split equally over the sellers on that month's roster; the manager has no personal target. To move or remove someone, change the roster first. A blank shop keeps the target it has. This month takes effect at once; a coming month waits until the 1st."
      />
      <p className="mt-2 text-sm">
        <Link href={`/retail/roster?month=${month}`} className="underline underline-offset-2">Open the roster for {monthLabel(month)}</Link>
      </p>
      {flag ? <p className={`mt-4 rounded-md px-3 py-2 text-sm ${q.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{flag}</p> : null}
      {readError ? <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{readError}</p> : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {window.map((m) => (
          <Link key={m} href={`/retail/targets?month=${m}`} className={m === month ? "rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground" : "rounded-md bg-card px-3 py-1.5 text-sm ring-1 ring-foreground/10"}>
            {monthLabel(m)}
          </Link>
        ))}
      </div>

      <p className="mt-4 text-sm text-muted-foreground">
        {row
          ? `${monthLabel(month)} is ${row.status ?? "set"}: retail Rs ${num.format(Number(row.retail?.total) || 0)}${row.approved_by ? `, last set by ${row.approved_by}` : ""}${row.applied_at ? ` on ${row.applied_at}` : ""}.`
          : `No targets are saved for ${monthLabel(month)} yet.${earlier ? ` The last month with targets is ${monthLabel(earlier)}.` : ""}`}
      </p>

      {!readError && codes.length ? (
        <form action={saveMonthTargets} className="mt-4 grid gap-4">
          <input type="hidden" name="month" value={month} />
          <div className="overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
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
                  const current = targetOf(row, code);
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
                    <Input name="ecom" inputMode="numeric" defaultValue={Number(row?.ecom?.target) ? String(row?.ecom?.target) : ""} aria-label="E-com target" className="w-40" />
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">Blank keeps the e-com target as it is.</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="note">Note (optional)</Label>
            <Textarea id="note" name="note" rows={2} maxLength={1000} />
          </div>
          <div>
            <Button type="submit">Save targets for {monthLabel(month)}</Button>
          </div>
        </form>
      ) : null}
    </Shell>
  );
}
