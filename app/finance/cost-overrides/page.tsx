import { Info } from "@/components/info";
import { MAX_RESULTS, MAX_SEARCH_LENGTH } from "@/lib/constants";
import type { CostOverridesQ } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { requireModule } from "@/lib/access";
import { addCostRow, saveCostRows } from "@/lib/actions/cost-overrides";
import { costErrorText, normaliseBarcode } from "@/lib/cost-overrides-form";
import { searchCosts } from "@/lib/records/cost-overrides";

export const dynamic = "force-dynamic";

function flagText(q: CostOverridesQ): string {
  if (q.e === "saved") return `Saved ${q.n ?? "the"} row${q.n === "1" ? "" : "s"}.`;
  if (q.e === "partial") return `Saved ${q.saved ?? "0"} row(s). ${q.refused ?? "Some"} row(s) were not saved because someone changed them after you opened the list. Search again and check them.`;
  if (q.e === "added") return "Barcode added.";
  if (q.e === "nothing") return "No row was changed, so nothing was saved.";
  if (q.e === "exists") return "That barcode is already in the list. Edit it in the results below.";
  return costErrorText(q.e);
}

// Barcode costs for the margin reports. Finance only: cost is margin data and is never shown to shop logins.
export default async function CostOverridesPage({ searchParams }: { searchParams: Promise<CostOverridesQ> }) {
  const email = await requireModule("finance");
  const q = await searchParams;

  const prefix = normaliseBarcode(q.q ?? "");
  let rows: Awaited<ReturnType<typeof searchCosts>>["rows"] = [];
  let capped = false;
  let loadError = "";
  if (prefix) {
    try {
      ({ rows, capped } = await searchCosts(prefix));
    } catch {
      loadError = "The costs could not be read from the database. Nothing is shown, so nothing can be overwritten.";
    }
  }
  const message = flagText(q);

  return (
    <Shell title="Barcode costs" email={email}>
      <p className="mt-2 text-sm">
        <Link href="/finance" className="underline">Back to finance</Link>
      </p>
      <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">The cost of each barcode, and its retail price where known. Search by the start of a barcode. Cost is required. Retail may be left blank.</Info></p>

      <form method="get" action="/finance/cost-overrides" className="mt-4">
        <Card>
          <CardContent className="flex flex-wrap items-end gap-3">
            <div className="grid gap-2">
              <Label htmlFor="q">Barcode (start of it)</Label>
              <Input id="q" name="q" inputMode="numeric" maxLength={MAX_SEARCH_LENGTH} defaultValue={prefix ?? ""} className="w-56" />
            </div>
            <Button type="submit">Search</Button>
          </CardContent>
        </Card>
      </form>

      {message ? <Alert className="mt-3 bg-muted"><AlertDescription className="text-inherit">{message}</AlertDescription></Alert> : null}
      {loadError ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{loadError}</AlertDescription></Alert> : null}

      {prefix && !loadError ? (
        rows.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">No barcode starts with {prefix}. You can add it below.</p>
        ) : (
          <form action={saveCostRows} className="mt-4 grid gap-3">
            <input type="hidden" name="q" value={prefix} />
            <p className="text-sm text-muted-foreground">
              {rows.length} shown{capped ? `, the first ${MAX_RESULTS}. There may be more: type more of the barcode to narrow it` : ""}. Only rows you change are saved.
            </p>
            <Card className="py-0">
              <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Barcode</TableHead>
                    <TableHead>Cost (PKR) *</TableHead>
                    <TableHead>Retail (PKR)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-sm">
                        {r.id}
                        <input type="hidden" name="barcode" value={r.id} />
                        <input type="hidden" name="version" value={String(r.version)} />
                      </TableCell>
                      <TableCell>
                        <Input name="cost" inputMode="numeric" defaultValue={r.doc.cost === null ? "" : String(r.doc.cost)} aria-label={`Cost for ${r.id}`} className="w-32" />
                      </TableCell>
                      <TableCell>
                        <Input name="retail" inputMode="numeric" defaultValue={r.doc.retail === null ? "" : String(r.doc.retail)} aria-label={`Retail for ${r.id}`} className="w-32" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </CardContent>
            </Card>
            <div>
              <Button type="submit">Save changes</Button>
            </div>
          </form>
        )
      ) : null}

      <form action={addCostRow} className="mt-6">
        <Card>
          <CardContent className="grid gap-3 sm:grid-cols-4">
            <p className="text-sm font-medium sm:col-span-4">Add a barcode</p>
            <div className="grid gap-2">
              <Label htmlFor="new-barcode">Barcode</Label>
              <Input id="new-barcode" name="barcode" inputMode="numeric" required maxLength={MAX_SEARCH_LENGTH} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="new-cost">Cost (PKR) *</Label>
              <Input id="new-cost" name="cost" inputMode="numeric" required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="new-retail">Retail (PKR)</Label>
              <Input id="new-retail" name="retail" inputMode="numeric" />
            </div>
            <div className="flex items-end">
              <Button type="submit">Add barcode</Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </Shell>
  );
}
