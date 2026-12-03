import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { createBank, uploadStatement } from "@/lib/actions/bank";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { accountLines, listAccounts } from "@/lib/records/bank";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export default async function BankPage({ searchParams }: { searchParams: Promise<{ account?: string; e?: string; added?: string; page?: string }> }) {
  const email = await requireUser();
  const q = await searchParams;
  const accounts = await listAccounts();
  const current = accounts.find((a) => a.id === q.account) || accounts[0];
  const lines = slicePage(current ? await accountLines(current.id) : [], readPage(q.page));

  return (
    <Shell title="Finance bank" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text="Paste a statement. There is no bank feed on this PC. Lines are kept once and labelled from the description. They are not yet matched to a shop slip."
      />
      {q.e ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">Use a bank name, the last four digits, and lines as date, description, debit, credit.</p> : null}
      {q.added ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{q.added} new lines. Duplicates were skipped.</p> : null}
      <form action={createBank} className="mt-4 flex flex-wrap gap-3 items-end">
        <label className="text-sm"><span className="block text-muted-foreground mb-1">Bank</span><Input name="bank" /></label>
        <label className="text-sm"><span className="block text-muted-foreground mb-1">Last 4</span><Input name="last4" className="w-24" /></label>
        <Button type="submit">Add account</Button>
      </form>
      {accounts.length ? (
        <div className="mt-4">
          <NavMenu label="Account" items={accounts.map((a) => ({ href: `/finance/bank?account=${a.id}`, label: `${a.bank} · ${a.last4}`, current: current?.id === a.id }))} />
        </div>
      ) : null}
      {current ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">{current.lines} lines · in Rs {pkr.format(Math.round(current.credit))} · out Rs {pkr.format(Math.round(current.debit))} · {current.unclassified} unclassified.</p>
          <form action={uploadStatement} className="mt-3">
            <input type="hidden" name="account" value={current.id} />
            <Textarea name="csv" rows={6} placeholder={"2026-11-01,Cash deposit DHA,0,150000\n2026-11-02,KE bill,42000,0"} />
            <Button className="mt-2" type="submit">Import</Button>
          </form>
          <div className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Description</TableHead><TableHead className="text-right">Out</TableHead><TableHead className="text-right">In</TableHead><TableHead>Label</TableHead></TableRow></TableHeader>
              <TableBody>
                {lines.total === 0 ? <TableRow><TableCell className="text-muted-foreground" colSpan={5}>No lines yet.</TableCell></TableRow> : lines.rows.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{l.date}</TableCell>
                    <TableCell>{l.description}</TableCell>
                    <TableCell className="text-right">{l.debit ? pkr.format(Math.round(l.debit)) : ""}</TableCell>
                    <TableCell className="text-right">{l.credit ? pkr.format(Math.round(l.credit)) : ""}</TableCell>
                    <TableCell>{l.category}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager {...lines} href={(n) => pageHref("/finance/bank", { account: current.id }, n)} />
        </>
      ) : <p className="mt-4 text-sm">Add an account, then paste its statement.</p>}
    </Shell>
  );
}
