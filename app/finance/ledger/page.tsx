import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveFinanceInputs } from "@/lib/actions/finance";
import { classifyAccountsAction } from "@/lib/actions/gl-classify";
import { CLASS_CHOICES, CLASSIFY_ERROR_TEXT } from "@/lib/gl-classify";
import { CASH_FINANCE_ROLES } from "@/lib/constants";
import { person } from "@/lib/access";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Disclosure } from "@/components/disclosure";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { getBillSales } from "@/lib/api/bill-sales";
import { inputsFor } from "@/lib/records/finance-inputs";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { requireUser } from "@/lib/session";
import { canOpen } from "@/lib/access";
import { AskPanel } from "@/components/ask-panel";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

export default async function FinanceLedgerPage({ searchParams }: { searchParams: Promise<{ e?: string; page?: string; bill?: string; classify?: string; n?: string }> }) {
  const email = await requireUser();
  const q = await searchParams;
  let error = "";
  let salesError = "";
  let data = null as Awaited<ReturnType<typeof getGlMonth>> | null;
  let sales = null as Awaited<ReturnType<typeof getBillSales>> | null;
  if (!glConfigured()) {
    error = "Add GTECH_API_KEY to mendeez-live/.env.local, then restart.";
  } else {
    try {
      data = await getGlMonth();
    } catch (e) {
      const missing = e instanceof Error && e.message === "missing-gl-key";
      error = missing ? "The ledger key is not set." : "The ledger API did not answer. Retail SQL is a separate login.";
    }
    try {
      sales = await getBillSales();
    } catch {
      salesError = "Bill-wise sales did not answer. The ledger above is separate.";
    }
  }
  const month = data ? data.from.slice(6, 10) + "-" + data.from.slice(0, 2) : "";
  const typed = month ? await inputsFor(month) : { inputGst: null, adjustment: null, note: "" };
  const canClassify = !!person(email) && CASH_FINANCE_ROLES.has(person(email)?.role || "");
  const classifyNote = q.classify === "ok" ? `Saved: ${Number(q.n) || 0} account(s) placed. The figures above now include them.` : q.classify ? (CLASSIFY_ERROR_TEXT as Record<string, string>)[q.classify] || "" : "";
  const pl = slicePage(data?.pl || [], readPage(q.page));
  const bill = slicePage(sales?.slices || [], readPage(q.bill));

  return (
    <Shell title="Finance: ledger and bill sales" email={email}>
      <FinanceNav active="ledger" />
      {error ? <Card><CardContent>{error}</CardContent></Card> : null}
      {data ? (
        <>
          {canOpen(email, "finance") ? (
            <p className="mb-2 text-sm">
              <Link href="/finance/pl" className="underline">Profit and loss, line by line</Link>
            </p>
          ) : null}
          <ReadMore
            className="text-sm text-muted-foreground"
            lines={2}
            text={`${data.from} to ${data.to}. Income and expenses use period activity. The balance sheet is the closing balance.`}
          />
          <section className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-4">
            <Stat label="Income" value={money(data.income)} />
            <Stat label="Expenses" value={money(data.expense)} />
            <Stat label="Net" value={money(data.net)} />
          </section>
          <Card className="mt-4 py-0">
            <CardContent className="px-0">
              <Table>
                <TableBody>
                  {pl.rows.map((line) => (
                    <TableRow key={line.label}>
                      <TableCell>{line.label}</TableCell>
                      <TableCell className="text-right">{money(line.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Pager {...pl} href={(n) => pageHref("/finance/ledger", { e: q.e, bill: q.bill }, n)} />
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            <Stat label="Assets" value={money(data.assets)} />
            <Stat label="Liabilities" value={money(data.liabilities)} />
            <Stat label="Equity" value={money(data.equity)} />
            <Stat label="Result still on P&L" value={money(data.resultOnPl)} />
          </section>
          <Card className="mt-4">
            <CardContent>
              <ReadMore
                className="text-sm"
                lines={2}
                text={
                  data.unclassified
                    ? `Balance-sheet check ${money(data.imbalance)}. ${data.unclassified} accounts with a balance are not in the dashboard's classification file, so they are left out of every figure above. Their closing balances add up to ${money(data.unclassifiedClosing ?? 0)}. They are listed below: until each is given a class, this page is incomplete by that much.`
                    : `Balance-sheet check ${money(data.imbalance)}. Every account with a balance is in the classification file.`
                }
              />
            </CardContent>
          </Card>
          {(data.unclassifiedAccounts ?? []).length ? (
            <Card className="mt-2">
              <CardContent>
                <Disclosure summary={<>Accounts left out ({(data.unclassifiedAccounts ?? []).length})</>} triggerClassName="py-0" contentClassName="pb-0">
                  {classifyNote ? <p className="mt-2 text-sm">{classifyNote}</p> : null}
                  <form action={classifyAccountsAction}>
                    <Table>
                      <TableHeader><TableRow><TableHead>Account</TableHead><TableHead>Name</TableHead><TableHead className="text-right">Movement this month</TableHead><TableHead className="text-right">Closing balance</TableHead>{canClassify ? <TableHead>Class</TableHead> : null}</TableRow></TableHeader>
                      <TableBody>
                        {(data.unclassifiedAccounts ?? []).map((a) => (
                          <TableRow key={a.code}>
                            <TableCell>{a.code}</TableCell><TableCell>{a.name || "no name from GTech"}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(a.movement)}</TableCell><TableCell className="text-right tabular-nums">{money(a.closing)}</TableCell>
                            {canClassify ? (
                              <TableCell>
                                <NativeSelect name={`class:${a.code}`} defaultValue="" aria-label={`Class for ${a.code}`}>
                                  <NativeSelectOption value="">Leave out</NativeSelectOption>
                                  {CLASS_CHOICES.map((c) => <NativeSelectOption key={c.sort} value={c.sort}>{c.label} ({c.stmt === "BS" ? "balance sheet" : "P&L"})</NativeSelectOption>)}
                                </NativeSelect>
                              </TableCell>
                            ) : null}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {canClassify ? (
                      <div className="mt-3 pb-1">
                        <Button type="submit">Save the classes chosen</Button>
                        <p className="mt-2 text-xs text-muted-foreground">Only rows with a class chosen are saved. Every figure on this page and on profit and loss moves when an account is placed, so check the name and the sign first. Each save is kept in the settings history.</p>
                      </div>
                    ) : null}
                  </form>
                </Disclosure>
              </CardContent>
            </Card>
          ) : null}
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Bill sales</h2>
          {salesError ? <p className="mt-2 text-sm">{salesError}</p> : null}
          {sales ? (
            <>
              <ReadMore
                className="mt-2 text-sm text-muted-foreground"
                lines={2}
                text={`${sales.from} to ${sales.to}. GiftKarte is included here and kept as its own line. Phones and cost are not on this page. Ex-GST sales stay blank: output GST is not taken as 18% of this total.`}
              />
              <section className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-4">
                <Stat label="Bill sales" value={money(sales.total)} />
                <Stat label="Of which GiftKarte" value={money(sales.gift)} />
                <Stat label="Input GST typed" value={typed.inputGst == null ? "—" : money(typed.inputGst)} />
              </section>
              <Card className="mt-4 py-0">
                <CardContent className="px-0">
                  <Table>
                    <TableBody>
                      {bill.rows.map((s) => (
                        <TableRow key={s.name}>
                          <TableCell>{s.name}{s.gift ? " · GiftKarte" : ""}</TableCell>
                          <TableCell className="text-right">{money(s.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
              <Pager {...bill} href={(n) => pageHref("/finance/ledger", { e: q.e, page: q.page }, n, "bill")} />
            </>
          ) : null}
          {month ? (
            <form action={saveFinanceInputs} className="mt-4">
              <Card>
                <CardContent className="flex flex-wrap gap-3 items-end">
                  <input type="hidden" name="month" value={month} />
                  <input type="hidden" name="back" value="ledger" />
                  <Label className="grid justify-items-start gap-1 leading-normal font-normal">
                    <span className="text-muted-foreground">Input GST for {month}</span>
                    <Input name="inputGst" defaultValue={typed.inputGst ?? ""} className="w-40" />
                  </Label>
                  <Label className="grid justify-items-start gap-1 leading-normal font-normal">
                    <span className="text-muted-foreground">P&L adjustment</span>
                    <Input name="adjustment" defaultValue={typed.adjustment ?? ""} className="w-40" />
                  </Label>
                  <Label className="grid justify-items-start gap-1 leading-normal font-normal">
                    <span className="text-muted-foreground">Note</span>
                    <Input name="note" defaultValue={typed.note} className="w-64" />
                  </Label>
                  <Button type="submit">Save</Button>
                  {typed.adjustment != null ? <ReadMore className="w-full text-sm text-muted-foreground" lines={2} text={`Ledger net ${money(data!.net)} · after adjustment ${money(data!.net + typed.adjustment)}. ${typed.note}`} /> : null}
                  {q.e ? <p className="w-full text-sm">Enter the GST and the adjustment as whole rupees, or leave them blank.</p> : null}
                </CardContent>
              </Card>
            </form>
          ) : null}
        </>
      ) : null}
      {canOpen(email, "finance") ? (
        <AskPanel dept="finance" examples={["What drives the net?", "Which bill lines are largest?", "Is the balance sheet balanced?"]} />
      ) : null}
    </Shell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold mt-1 tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
