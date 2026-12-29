import Link from "next/link";
import { Info } from "@/components/info";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { getVendorAgingData } from "@/lib/live/vendor-aging";
import type { VendorAgingData } from "@/lib/types";
import { AGING_BUCKETS, agingReport } from "@/lib/vendor-aging";
import { FinanceNav } from "../_nav";
import { agingParams } from "./params";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const cell = (n: number) => (n ? pkr.format(n) : "—");

// What each vendor is owed on a date, split by the age of the bills that make it up. Finance only.
export default async function VendorAgingPage({ searchParams }: { searchParams: Promise<{ asof?: string; vendor?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const { asOf, today, vendor } = agingParams(q.asof, q.vendor);
  let data: VendorAgingData | null = null;
  try {
    data = await getVendorAgingData();
  } catch {
    data = null;
  }
  const report = data ? agingReport(data, asOf, vendor) : null;
  const one = vendor ? report?.rows[0] : undefined;
  const off = report?.rows.filter((r) => r.inactive) ?? [];
  const future = data?.bills.filter((b) => b.posted > today) ?? [];
  const query = (extra: Record<string, string>) => new URLSearchParams({ asof: asOf, ...(vendor ? { vendor } : {}), ...extra }).toString();

  return (
    <Shell title="Finance: vendor aging" email={email}>
      <FinanceNav active="vendor-aging" />
      <p className="mt-3 text-sm text-muted-foreground">
        What each vendor is owed on the date, matched to their newest bills first.{data ? ` GTech read at ${data.generated} PKT.` : ""}{" "}
        <Info>
          Each vendor&apos;s balance is their opening balance at 31 Dec 2022, plus posted purchase bills (PBD, PBF, PBP, PID, PBS), less payments and returns.
          It is built from the vendor&apos;s own documents because GTech posts nearly all vendors to one Trade creditors account, so it will not tie to that
          ledger account, and a journal voucher against a vendor is not seen. Age is counted from the invoice date. A balance no bill covers is in 120+.
          Vendors in credit with us (advances) and settled vendors are not listed. A vendor switched off in GTech is listed while it is still owed, marked inactive.
        </Info>
      </p>

      <form className="mt-4 flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="asof">As of date</Label>
          <Input id="asof" name="asof" type="date" defaultValue={asOf} min="2023-01-01" max={today} className="w-44" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="vendor">Vendor</Label>
          <NativeSelect id="vendor" name="vendor" defaultValue={vendor} key={vendor}>
            <NativeSelectOption value="">All vendors</NativeSelectOption>
            {[...(data?.vendors ?? [])].sort((a, b) => a.name.localeCompare(b.name)).map((v) => (
              <NativeSelectOption key={v.code} value={v.code}>{v.name} ({v.code}){v.inactive ? ", inactive" : ""}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <Button type="submit">Show</Button>
        <Button variant="outline" nativeButton={false} render={<a href={`/finance/vendor-aging/export?${query({ format: "xlsx" })}`} />}>Excel</Button>
        <Button variant="outline" nativeButton={false} render={<a href={`/finance/vendor-aging/export?${query({ format: "csv" })}`} />}>CSV</Button>
      </form>

      {!report ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">GTech could not be read, so no figures are shown. Try again in a minute.</AlertDescription></Alert> : null}
      {future.length ? (
        <Alert variant="warning" className="mt-3">
          <AlertDescription className="text-inherit">
            Left out because they are dated in the future: {future.map((b) => `${b.no} (Rs ${pkr.format(b.amount)}, ${b.posted})`).join(", ")}. Correct the date in GTech.
          </AlertDescription>
        </Alert>
      ) : null}

      {report ? (
        <Card className="mt-4">
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vendor code</TableHead>
                  <TableHead>Vendor name</TableHead>
                  <TableHead className="text-right">Total payable</TableHead>
                  {AGING_BUCKETS.map((b) => <TableHead key={b} className="text-right">{b}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.rows.map((r) => (
                  <TableRow key={r.code}>
                    <TableCell>{r.code}</TableCell>
                    <TableCell><Link className="underline" href={`/finance/vendor-aging?asof=${asOf}&vendor=${encodeURIComponent(r.code)}`}>{r.name}</Link>{r.inactive ? <span className="text-xs text-amber-700"> inactive</span> : null}</TableCell>
                    <TableCell className="text-right font-medium">{pkr.format(r.payable)}</TableCell>
                    {r.buckets.map((n, i) => <TableCell key={AGING_BUCKETS[i]} className="text-right">{cell(n)}</TableCell>)}
                  </TableRow>
                ))}
                {report.rows.length ? (
                  <TableRow className="font-medium">
                    <TableCell />
                    <TableCell>Grand total ({report.rows.length} vendors)</TableCell>
                    <TableCell className="text-right">{pkr.format(report.total)}</TableCell>
                    {report.buckets.map((n, i) => <TableCell key={AGING_BUCKETS[i]} className="text-right">{cell(n)}</TableCell>)}
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
            {report.rows.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nothing was owed{vendor ? " to this vendor" : ""} on this date.</p> : null}
            {off.length && !vendor ? <p className="mt-2 text-xs text-muted-foreground">Includes Rs {pkr.format(off.reduce((s, r) => s + r.payable, 0))} owed to {off.length} inactive vendor{off.length === 1 ? "" : "s"}.</p> : null}
            {report.unallocated ? <p className="mt-2 text-xs text-muted-foreground">120+ includes Rs {pkr.format(report.unallocated)} that no bill covers (opening balances and other entries).</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {one ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Bills that make up the balance</h2>
          <Card className="mt-2">
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill</TableHead>
                    <TableHead>Invoice date</TableHead>
                    <TableHead className="text-right">Age (days)</TableHead>
                    <TableHead className="text-right">Bill amount</TableHead>
                    <TableHead className="text-right">Still owed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {one.invoices.map((i) => (
                    <TableRow key={i.no}>
                      <TableCell>{i.no}</TableCell>
                      <TableCell>{i.date}</TableCell>
                      <TableCell className="text-right">{i.age}</TableCell>
                      <TableCell className="text-right">{pkr.format(i.amount)}</TableCell>
                      <TableCell className="text-right">{pkr.format(i.allocated)}</TableCell>
                    </TableRow>
                  ))}
                  {one.unallocated ? (
                    <TableRow>
                      <TableCell colSpan={4}>No bill (opening balance or other entry)</TableCell>
                      <TableCell className="text-right">{pkr.format(one.unallocated)}</TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      ) : null}
    </Shell>
  );
}
