import type { ReactNode } from "react";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, slicePage } from "@/components/pager";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { chequeTotals } from "@/lib/cheque";
import { CHEQUE_SHOWS } from "@/lib/constants";
import type { Cheque } from "@/lib/types";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 });
const rs = (n: number) => `Rs ${pkr.format(n)}`;
const day = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * The cheque list, the same on Finance and on Production: date, vendor, amount, status. It has no buttons of its own;
 * Finance passes `extra` for its last column.
 */
export function ChequeList({ cheques, show, page, path, query = {}, extra }: { cheques: Cheque[]; show?: string; page: number; path: string; query?: Record<string, string>; extra?: (cheque: Cheque) => ReactNode }) {
  const picked = CHEQUE_SHOWS.some(([id]) => id === show) ? String(show) : "";
  const totals = chequeTotals(cheques);
  const list = slicePage(picked ? cheques.filter((c) => c.cleared === (picked === "cleared")) : cheques, page);
  return (
    <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {([["Not cleared", totals.open], ["Cleared", totals.cleared]] as const).map(([label, t]) => (
          <Card key={label}>
            <CardContent>
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-xl font-semibold tabular-nums">{rs(t.amount)}</p>
              <p className="text-xs text-muted-foreground">{t.count} {t.count === 1 ? "cheque" : "cheques"}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="mt-4">
        <NavMenu label="Status" items={CHEQUE_SHOWS.map(([id, label]) => ({ href: pageHref(path, { ...query, show: id }, 1), label, current: picked === id }))} />
      </div>
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Issue date</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                {extra ? <TableHead /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.length === 0 ? (
                <TableRow><TableCell colSpan={extra ? 5 : 4} className="text-muted-foreground">{picked ? "No cheques with this status." : "No cheques have been entered yet."}</TableCell></TableRow>
              ) : null}
              {list.rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="whitespace-nowrap">{day(c.issue_date)}</TableCell>
                  <TableCell className="min-w-40 whitespace-normal">{c.vendor}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(c.amount)}</TableCell>
                  <TableCell><Badge variant={c.cleared ? "secondary" : "outline"}>{c.cleared ? "Cleared" : "Not Cleared"}</Badge></TableCell>
                  {extra ? <TableCell className="whitespace-normal">{extra(c)}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...list} href={(n) => pageHref(path, { ...query, show: picked }, n)} />
    </>
  );
}
