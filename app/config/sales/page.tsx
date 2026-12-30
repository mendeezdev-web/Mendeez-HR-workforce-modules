import Link from "next/link";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { saveSaleList } from "@/lib/actions/sale-list";
import { SALE_LIST_MAX, SALE_NAME_MAX, SALE_SETUP_KEY } from "@/lib/constants";
import { readAppConfigRow } from "@/lib/live/app-config";
import { campaignName, saleList, saleOn } from "@/lib/sale-campaign";
import { pktToday } from "@/lib/services/dates";
import type { SaleRow } from "@/lib/types";

export const dynamic = "force-dynamic";

type Setup = { name?: string; launch?: string; to?: string; sales?: unknown };

export default async function SaleListPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("access");
  const q = await searchParams;
  const row = await readAppConfigRow<Setup>(SALE_SETUP_KEY).catch(() => null);
  const today = pktToday();

  let rows: SaleRow[] = [];
  let now = "";
  if (row) {
    const setup = row.value;
    // before the first save the form starts with the one sale the setup holds
    rows = saleList(setup) ?? [{ name: campaignName(setup.name), first: setup.launch || "", last: setup.to || "" }];
    const sale = saleOn(setup, today);
    now = !sale.live
      ? "No sale is on today, so no sale name is shown."
      : `Today the pages show ${sale.name || "a sale without a name"}.${sale.tables ? "" : " Its red tables and zones are not set up, so those parts are hidden."}`;
  }
  const lines = Math.min(SALE_LIST_MAX, rows.length + 4);
  const state = (r: SaleRow) => (today > r.last ? "Over" : today >= r.first ? "On now" : "Coming");

  return (
    <Shell title="Sale list" email={email}>
      <p className="mt-2 text-sm">
        <Link href="/config" className="underline">Back to settings</Link>
      </p>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        The pages show the name of the sale that is on, and change it by themselves at midnight. Between sales no name is shown. This list changes names only: targets, commission and prices stay as they are.
      </p>
      {q.ok ? (
        <Alert variant="success" className="mt-3">
          <AlertDescription className="text-inherit">Saved. The pages follow within a few minutes.</AlertDescription>
        </Alert>
      ) : null}
      {q.e ? (
        <Alert variant="error" className="mt-3">
          <AlertDescription className="text-inherit">{q.e.slice(0, 240)}</AlertDescription>
        </Alert>
      ) : null}
      {!row ? (
        <Alert variant="error" className="mt-3">
          <AlertDescription className="text-inherit">The sale setup could not be read. The form is not shown, so nothing can be overwritten.</AlertDescription>
        </Alert>
      ) : (
        <>
          <p className="mt-3 text-sm font-medium">{now}</p>
          {/* key: the boxes keep what was typed, so they are drawn again when the saved list changes */}
          <form key={row.updated_at} action={saveSaleList} className="mt-3 grid max-w-3xl gap-4">
            <input type="hidden" name="seen" value={row.updated_at} />
            <Card>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Sale name</TableHead>
                      <TableHead>First day</TableHead>
                      <TableHead>Last day</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Array.from({ length: lines }, (_, i) => {
                      const r = rows[i];
                      return (
                        <TableRow key={i}>
                          <TableCell><Input name={`name-${i}`} defaultValue={r?.name ?? ""} maxLength={SALE_NAME_MAX} aria-label={`Sale name, row ${i + 1}`} className="min-w-44" /></TableCell>
                          <TableCell><Input type="date" name={`first-${i}`} defaultValue={r?.first ?? ""} aria-label={`First day, row ${i + 1}`} /></TableCell>
                          <TableCell><Input type="date" name={`last-${i}`} defaultValue={r?.last ?? ""} aria-label={`Last day, row ${i + 1}`} /></TableCell>
                          <TableCell>{r ? <Badge variant="outline">{state(r)}</Badge> : null}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <p className="mt-3 text-xs text-muted-foreground">
                  Both days are sale days. To remove a sale, empty its row. Two sales cannot share a day. More empty rows come after you save. The last day is shown only here, never to the shops.
                </p>
              </CardContent>
            </Card>
            <Button type="submit" className="w-fit">Save list</Button>
          </form>
        </>
      )}
    </Shell>
  );
}
