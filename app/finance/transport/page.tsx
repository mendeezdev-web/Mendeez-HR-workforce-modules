import { Info } from "@/components/info";
import { BANK_WINDOW, MONTH_ABBRS, TRANSPORT_BILL_LABEL, TRANSPORT_LINE_LABEL, TRANSPORT_STATUS_TONE } from "@/lib/constants";
import type { BankMatch, FinanceTransport } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { BillActions, TransportNotice } from "@/components/transport-forms";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Disclosure } from "@/components/disclosure";
import { canOpen, readOnly, requireModule } from "@/lib/access";
import { getFinanceTransport } from "@/lib/live/finance-transport";
import { pktToday } from "@/lib/services/dates";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => "Rs " + pkr.format(Math.round(n));

const monthLabel = (m: string) => (/^\d{4}-\d{2}$/.test(m) ? `${MONTH_ABBRS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : m);

function BankCell({ match }: { match: BankMatch | undefined }) {
  if (!match) return <span className="text-muted-foreground">—</span>;
  if (match.state === "matched") {
    return (
      <span className="text-emerald-700">
        {match.line.date} · {match.line.account}
        <span className="block max-w-56 truncate text-xs text-muted-foreground" title={match.line.description}>{match.line.description}</span>
      </span>
    );
  }
  if (match.state === "no-payment") return <span className="text-muted-foreground">Paid before payments were recorded</span>;
  return <span className="font-medium text-red-700">Not found in the bank</span>;
}

// Transport bills for finance: what is billed, accepted, owed and paid, by month and by transporter; the month's bills
// with the trip check, the review forms (verify, dispute, mark paid with the payment) and the bank match. Finance only.
export default async function FinanceTransportPage({ searchParams }: { searchParams: Promise<{ month?: string; saved?: string; e?: string; m?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  let data: FinanceTransport | null = null;
  try {
    data = await getFinanceTransport();
  } catch {
    data = null;
  }
  const writes = !readOnly(email);
  const canPay = writes && canOpen(email, "finance");
  const canDispute = writes && (canPay || canOpen(email, "warehouse"));
  const current = pktToday().slice(0, 7);
  const months = data?.byMonth.months ?? [];
  const month = q.month && /^\d{4}-\d{2}$/.test(q.month) ? q.month : months.find((m) => m.bills > 0)?.month ?? current;
  const bills = (data?.bills ?? []).filter((b) => b.month === month).sort((a, b) => a.vendor.localeCompare(b.vendor) || a.no.localeCompare(b.no));
  const all = data?.byMonth.all;
  const notInBank = data ? [...data.bank.values()].filter((m) => m.state === "not-found").length : 0;

  return (
    <Shell title="Finance: transport" email={email}>
      <FinanceNav active="transport" />
      <p className="mt-3 text-sm text-muted-foreground">A paid bill is looked for in the pasted bank statements: the same amount,{` ${BANK_WINDOW.before} days before to ${BANK_WINDOW.after} days after`} the payment date. {data?.generated ? ` Gate passes read at ${data.generated} PKT.` : ""} <Info>Vendor transport bills as the warehouse entered them, each checked line by line against that month&apos;s gate passes and logged trips. Payable is what the check accepts: matched lines, and lines above the logged charge only up to that charge. Owed is the payable on verified bills not yet paid.</Info></p>
      <TransportNotice flag={q.saved ? "saved" : q.e} message={q.m} />
      {!data ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">The transport list could not be read, so no figures are shown. Try again in a minute.</AlertDescription></Alert> : null}
      {data?.error ? <Alert variant="warning" className="mt-3"><AlertDescription className="text-inherit">{data.error}</AlertDescription></Alert> : null}
      {data?.bankError ? <Alert variant="warning" className="mt-3"><AlertDescription className="text-inherit">{data.bankError}</AlertDescription></Alert> : null}

      {data && all ? (
        <>
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Owed: verified, not paid" value={money(all.owed)} sub={`${all.owedBills} bills`} cls={all.owed ? "text-amber-800" : ""} />
            <Kpi label="Waiting for finance" value={money(all.toCheck)} sub={`${all.toCheckBills} draft or disputed bills, as billed`} />
            <Kpi
              label="Paid"
              value={money(all.paid)}
              sub={`${all.paidBills} bills${all.paidNoAmount ? ` · ${all.paidNoAmount} without a recorded amount` : ""}`}
            />
            <Kpi label="Paid, not found in the bank" value={String(notInBank)} sub="paid bills with no matching bank line" cls={notInBank ? "text-red-700" : ""} />
          </section>

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">By month</h2>
          <div className="mt-2 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Bills</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                  <TableHead className="text-right">Payable</TableHead>
                  <TableHead className="text-right">Logged trips</TableHead>
                  <TableHead className="text-right">Waiting</TableHead>
                  <TableHead className="text-right">Owed</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {months.map((r) => (
                  <TableRow key={r.month} className={r.month === month ? "bg-muted/50" : ""}>
                    <TableCell>
                      <Link href={`/finance/transport?month=${r.month}`} className="underline">{monthLabel(r.month)}</Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.bills}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.billed)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.payable)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{money(r.logged)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.toCheck ? money(r.toCheck) : "—"}</TableCell>
                    <TableCell className={`text-right tabular-nums ${r.owed ? "text-amber-800" : ""}`}>{r.owed ? money(r.owed) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {r.paid ? money(r.paid) : "—"}
                      {r.paidNoAmount ? <span className="block text-xs text-muted-foreground">+{r.paidNoAmount} not recorded</span> : null}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="font-medium">
                  <TableCell>All months</TableCell>
                  <TableCell className="text-right tabular-nums">{all.bills}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(all.billed)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(all.payable)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(all.logged)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(all.toCheck)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(all.owed)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(all.paid)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
          {months.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No bills or logged trips yet.</p> : null}

          {data.byVendor.length ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">By transporter</h2>
              <div className="mt-2 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Transporter</TableHead>
                      <TableHead className="text-right">Bills</TableHead>
                      <TableHead className="text-right">Billed</TableHead>
                      <TableHead className="text-right">Payable</TableHead>
                      <TableHead className="text-right">Owed</TableHead>
                      <TableHead className="text-right">Paid</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.byVendor.map((v) => (
                      <TableRow key={v.vendor}>
                        <TableCell>{v.vendor}</TableCell>
                        <TableCell className="text-right tabular-nums">{v.bills}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(v.billed)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(v.payable)}</TableCell>
                        <TableCell className="text-right tabular-nums">{v.owed ? money(v.owed) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{v.paid ? money(v.paid) : "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          ) : null}

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Bills for {monthLabel(month)}</h2>
          {bills.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No bills for {monthLabel(month)}. The warehouse enters bills on its transport page.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Billed</TableHead>
                    <TableHead className="text-right">Payable</TableHead>
                    <TableHead>Check</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead>Bank</TableHead>
                    <TableHead>Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bills.map((b) => (
                    <TableRow key={b.id} className="align-top">
                      <TableCell>
                        <span className="font-medium">{b.vendor}</span>
                        <span className="block text-xs text-muted-foreground">No. {b.no || "—"}{b.date ? ` · ${b.date}` : ""}</span>
                        {b.statusNote ? <span className="block max-w-56 text-xs text-muted-foreground">“{b.statusNote}”</span> : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={TRANSPORT_STATUS_TONE[b.status] ?? "bg-muted"}>{TRANSPORT_BILL_LABEL[b.status] ?? b.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(b.total)}
                        {!b.ties ? <span className="block text-xs text-red-700">lines add to {money(b.linesTotal)}</span> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(b.payable)}
                        {b.total !== b.payable ? <span className="block text-xs text-amber-800">{money(b.total - b.payable)} not accepted</span> : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Disclosure
                          summary={<>{b.matched} of {b.lines} lines matched{b.issues ? `, ${b.issues} to look at` : ""}</>}
                          triggerClassName="py-0 text-xs font-normal"
                          contentClassName="pb-0 text-xs"
                        >
                          <ul className="mt-1 space-y-0.5">
                            {b.results.map((l) => (
                              <li key={l.n} className={l.status === "matched" ? "" : "text-red-700"}>
                                {l.date} · {l.destination || l.ref} · {money(l.amount)} · {TRANSPORT_LINE_LABEL[l.status] ?? l.status}
                                {l.expected != null && l.status === "rate-diff" ? ` (logged ${money(l.expected)})` : ""}
                              </li>
                            ))}
                          </ul>
                          {b.pending ? <p className="mt-1 text-muted-foreground">{b.pending} trips of the month are on no bill.</p> : null}
                        </Disclosure>
                      </TableCell>
                      <TableCell className="text-xs">
                        {b.status === "paid" ? (
                          b.paidAmount != null ? (
                            <>
                              {money(b.paidAmount)} on {b.paidOn}
                              {b.paidRef ? <span className="block text-muted-foreground">Ref {b.paidRef}</span> : null}
                              {b.paidAmount !== b.payable ? <span className="block text-amber-800">{money(b.paidAmount - b.payable)} against payable</span> : null}
                            </>
                          ) : (
                            <span className="text-muted-foreground">Not recorded</span>
                          )
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{b.status === "paid" ? <BankCell match={data.bank.get(b.id)} /> : "—"}</TableCell>
                      <TableCell>
                        <BillActions bill={{ id: b.id, status: b.status }} canPay={canPay} canDispute={canDispute} back="finance" month={month} payable={b.payable} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      ) : null}
    </Shell>
  );
}

function Kpi({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${cls}`}>{value}</p>
        {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}
