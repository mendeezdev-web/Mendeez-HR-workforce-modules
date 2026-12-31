import { ADMIN_EXPENSE_HEADS, ADMIN_EXPENSE_MESSAGES, ADMIN_EXPENSES_PAGE } from "@/lib/constants";
import type { AdminExpense } from "@/lib/types";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Disclosure } from "@/components/disclosure";
import { ExpenseReceipt } from "@/components/expense-receipt";
import { Shell } from "@/components/shell";
import { SlipField } from "@/components/slip-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { decidesFinance, homeFor, person } from "@/lib/access";
import { addExpenseAction, addReceiptAction, approveAllExpensesAction, decideExpenseAction, postExpenseAction, removeExpenseAction, sendDraftsAction } from "@/lib/actions/admin-expenses";
import { requireUser } from "@/lib/session";
import { monthStart, pktToday } from "@/lib/services/dates";
import { approvesExpenses, draftsOf, expensesOf, isMonth, seesAllExpenses, seesExpense, takesReceipt, usesExpenses, waitingEntries } from "@/lib/services/admin-expenses";
import { userMessage } from "@/lib/services/errors";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (n: number) => (n ? pkr.format(n) : "-");
const monthName = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const dayText = (d: string) => new Date(d + "T00:00:00Z").toLocaleString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const STATUS: Record<AdminExpense["status"], { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  draft: { label: "Not sent yet", variant: "outline" },
  waiting: { label: "Waiting for Ata Sb", variant: "outline" },
  approved: { label: "Approved", variant: "secondary" },
  rejected: { label: "Rejected", variant: "destructive" },
};

/** For an own entry saved without a photo, until it is decided. */
function AddReceipt({ entry }: { entry: AdminExpense }) {
  return (
    <Disclosure summary="Add a receipt photo" triggerClassName="py-1 text-xs font-normal">
      <form action={addReceiptAction} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="month" value={entry.date.slice(0, 7)} />
        <input type="hidden" name="id" value={entry.id} />
        <SlipField name="receipt" label="Receipt photo" />
        <Button type="submit" size="sm" variant="outline">Add</Button>
      </form>
    </Disclosure>
  );
}

// Admin > Expenses (bug doc tab 78): the expense sheet in the columns of the paper format. Entries go to Ata Sb for
// approval; a rejected entry stays on the sheet, struck through, and is left out of the totals.
export default async function AdminExpensesPage({ searchParams }: { searchParams: Promise<{ month?: string; ok?: string; e?: string; date?: string }> }) {
  const email = await requireUser();
  if (!usesExpenses(email)) redirect(homeFor(email));
  const sp = await searchParams;
  const today = pktToday();
  const thisMonth = today.slice(0, 7);
  const month = sp.month && isMonth(sp.month) && sp.month <= thisMonth ? sp.month : thisMonth;
  const approver = approvesExpenses(email);
  const finance = decidesFinance(email);
  const all = seesAllExpenses(email);

  let rows: AdminExpense[] = [];
  let drafts: AdminExpense[] = [];
  let readError = "";
  try {
    // drafts are the author's own and stay off the sheet until they are sent
    [rows, drafts] = await Promise.all([expensesOf(month).then((l) => l.filter((r) => r.status !== "draft" && seesExpense(r, email))), draftsOf(email)]);
  } catch (e) {
    readError = userMessage(e, "The sheet could not be read.");
  }
  const formDate = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  // Ata's queue has no age limit: months other than the one on show are linked, however old
  const elsewhere = approver ? await waitingEntries().then((l) => [...new Set(l.map((e) => e.date.slice(0, 7)))].filter((m) => m !== month), () => null) : [];
  const counted = rows.filter((r) => r.status !== "rejected");
  const waiting = rows.filter((r) => r.status === "waiting");
  const sumOf = (list: AdminExpense[]) => list.reduce((a, r) => a + r.amount, 0);
  const headTotal = (key: string) => sumOf(counted.filter((r) => r.head === key));
  const flag = sp.ok || sp.e || "";
  const message = ADMIN_EXPENSE_MESSAGES[flag];
  const prev = monthStart(month + "-01", -1).slice(0, 7);
  const next = monthStart(month + "-01", 1).slice(0, 7);
  const href = (m: string) => `${ADMIN_EXPENSES_PAGE}?month=${m}`;

  return (
    <Shell
      title="Admin expenses"
      email={email}
      info={<>The admin expense sheet. Save your entries (any days, as many as you need), each with a photo of its receipt if you have one, then tick them and press Send for approval at the bottom: they go to Ata Sb together, who approves or rejects each one. Totals count the approved and waiting entries; rejected ones stay on the sheet but are left out. {all ? "You see everybody's entries." : "You see your own entries; Ata Sb and finance see them too."}</>}
    >
      <p className="text-sm">
        <Link href="/admin-desk" className="text-muted-foreground underline">Back to Admin and IT</Link>
      </p>

      {message ? (
        <Alert variant={message[0] ? "success" : "error"} className="mt-3">
          <AlertDescription className="text-inherit">{message[1]}</AlertDescription>
        </Alert>
      ) : null}
      {readError ? (
        <Alert variant="error" className="mt-3">
          <AlertDescription className="text-inherit">The sheet could not be read, so it is not shown. Nothing has been lost. Reload in a minute. ({readError.slice(0, 200)})</AlertDescription>
        </Alert>
      ) : null}

      {elsewhere === null ? (
        <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">The other months could not be read, so entries waiting there are not listed. Reload in a minute.</AlertDescription></Alert>
      ) : elsewhere.length ? (
        <Alert variant="warning" className="mt-3">
          <AlertDescription className="text-inherit">
            Also waiting for you in {elsewhere.map((m, i) => <span key={m}>{i ? ", " : ""}<Link href={href(m)} className="underline">{monthName(m)}</Link></span>)}.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-base">Add an expense</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={addExpenseAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[10rem_1fr_9rem_14rem] lg:items-end">
            <div className="grid gap-1.5">
              <Label htmlFor="x-date">Date</Label>
              <Input id="x-date" name="date" type="date" required defaultValue={formDate} max={today} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="x-title">Account title &amp; explanation</Label>
              <Input id="x-title" name="title" required minLength={3} maxLength={300} placeholder="e.g. AC repair, head office" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="x-amount">Amount (Rs)</Label>
              <Input id="x-amount" name="amount" required inputMode="numeric" pattern="[0-9,]+" placeholder="at most 5,000,000" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="x-head">Head</Label>
              <NativeSelect id="x-head" name="head" required defaultValue="">
                <NativeSelectOption value="" disabled>Pick one</NativeSelectOption>
                {ADMIN_EXPENSE_HEADS.map((h) => <NativeSelectOption key={h.key} value={h.key}>{h.label}</NativeSelectOption>)}
              </NativeSelect>
            </div>
            <div className="lg:col-span-2">
              <SlipField name="receipt" label="Photo of the receipt (optional)" />
            </div>
            <Button type="submit" className="w-fit">Save</Button>
          </form>
        </CardContent>
      </Card>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Link href={href(prev)} aria-label="Previous month" className={buttonVariants({ variant: "outline", size: "sm" })}>◀</Link>
        <h2 className="text-base font-semibold">{monthName(month)}</h2>
        {month < thisMonth ? <Link href={href(next)} aria-label="Next month" className={buttonVariants({ variant: "outline", size: "sm" })}>▶</Link> : null}
        <span className="ml-2 text-sm text-muted-foreground">
          {rows.length} {rows.length === 1 ? "entry" : "entries"} · Rs {pkr.format(sumOf(counted))}
          {waiting.length ? ` · ${waiting.length} waiting (Rs ${pkr.format(sumOf(waiting))})` : ""}
        </span>
        {approver && waiting.length ? (
          <form action={approveAllExpensesAction} className="ml-auto">
            <input type="hidden" name="month" value={month} />
            <Button type="submit" size="sm">Approve all {waiting.length} waiting</Button>
          </form>
        ) : null}
      </div>

      {!readError ? (
        <Table className="mt-3">
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">S. No.</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="min-w-56">Account Titles &amp; Explanation</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              {ADMIN_EXPENSE_HEADS.map((h) => <TableHead key={h.key} className="max-w-24 whitespace-normal text-right">{h.label}</TableHead>)}
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Approval</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={ADMIN_EXPENSE_HEADS.length + 6} className="text-muted-foreground">Nothing entered for {monthName(month)}.</TableCell>
              </TableRow>
            ) : rows.map((r, i) => {
              const off = r.status === "rejected";
              const mine = r.by.toLowerCase() === email.toLowerCase();
              return (
                <TableRow key={r.id} className={off ? "text-muted-foreground" : undefined}>
                  <TableCell className="tabular-nums">{i + 1}</TableCell>
                  <TableCell className="whitespace-nowrap">{dayText(r.date)}</TableCell>
                  <TableCell className="whitespace-normal">
                    <span className={off ? "line-through" : undefined}>{r.title}</span>
                    <span className="block text-xs text-muted-foreground">by {r.by_name}</span>
                    <ExpenseReceipt entry={r} />
                    {takesReceipt(r, email) ? <AddReceipt entry={r} /> : null}
                  </TableCell>
                  <TableCell className={cn("text-right tabular-nums", off && "line-through")}>{pkr.format(r.amount)}</TableCell>
                  {ADMIN_EXPENSE_HEADS.map((h) => (
                    <TableCell key={h.key} className={cn("text-right tabular-nums", off && "line-through")}>{r.head === h.key ? pkr.format(r.amount) : "-"}</TableCell>
                  ))}
                  <TableCell className={cn("text-right font-medium tabular-nums", off && "line-through")}>{pkr.format(r.amount)}</TableCell>
                  <TableCell className="whitespace-normal">
                    <Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>
                    {r.decided_at ? <span className="mt-1 block text-xs text-muted-foreground">{r.decided_at.slice(0, 10)}{r.note ? ` · ${r.note}` : ""}</span> : null}
                    {r.posted ? <span className="mt-1 block text-xs text-emerald-700">In GTech: {r.posted.voucher}<span className="block text-muted-foreground">{person(r.posted.by)?.name || r.posted.by}, {r.posted.at.slice(0, 10)}{r.posted_before?.length ? ` · was ${r.posted_before.map((x) => x.voucher).join(", ")}` : ""}</span></span> : r.status === "approved" ? <span className="mt-1 block text-xs text-muted-foreground">Not posted to GTech yet</span> : null}
                    {finance && r.status === "approved" ? (
                      <form action={postExpenseAction} className="mt-2 flex flex-wrap items-center gap-1.5">
                        <input type="hidden" name="month" value={month} />
                        <input type="hidden" name="id" value={r.id} />
                        <Input name="voucher" required minLength={3} maxLength={40} placeholder="GTech voucher no." aria-label={`GTech voucher number for ${r.title}`} className="h-8 w-36" />
                        <Button type="submit" size="sm" variant="outline">{r.posted ? "Correct" : "Posted"}</Button>
                      </form>
                    ) : null}
                    {approver && r.status === "waiting" ? (
                      <form action={decideExpenseAction} className="mt-2 flex flex-wrap items-center gap-1.5">
                        <input type="hidden" name="month" value={month} />
                        <input type="hidden" name="id" value={r.id} />
                        <Input name="note" maxLength={200} placeholder="Note (needed to reject)" className="h-8 w-40" />
                        <Button type="submit" size="sm" name="decision" value="approved">Approve</Button>
                        <Button type="submit" size="sm" variant="outline" name="decision" value="rejected">Reject</Button>
                      </form>
                    ) : null}
                    {mine && r.status === "waiting" ? (
                      <form action={removeExpenseAction} className="mt-1">
                        <input type="hidden" name="month" value={month} />
                        <input type="hidden" name="id" value={r.id} />
                        <Button type="submit" size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground">Remove</Button>
                      </form>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          {rows.length ? (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3} className="font-medium">Total (approved and waiting)</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{pkr.format(sumOf(counted))}</TableCell>
                {ADMIN_EXPENSE_HEADS.map((h) => <TableCell key={h.key} className="text-right font-semibold tabular-nums">{rs(headTotal(h.key))}</TableCell>)}
                <TableCell className="text-right font-semibold tabular-nums">{pkr.format(sumOf(counted))}</TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          ) : null}
        </Table>
      ) : null}

      {!readError ? (
        <Card className="mt-8">
          <CardHeader>
            <CardTitle className="text-base">Saved, not sent yet ({drafts.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {drafts.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing in your list. Add entries above, for one day or many days, and they appear here until you send them.</p>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10"><span className="sr-only">Send</span></TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="min-w-56">Account Titles &amp; Explanation</TableHead>
                      <TableHead>Head</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {drafts.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          {/* belongs to the Send form below (form=), so the Remove forms in this table stay separate */}
                          <Checkbox name="ids" value={r.id} form="send-drafts" defaultChecked aria-label={`Send ${r.title}`} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{dayText(r.date)} {r.date.slice(0, 4)}</TableCell>
                        <TableCell className="whitespace-normal">
                          <span className="block">{r.title}</span>
                          <ExpenseReceipt entry={r} />
                          {takesReceipt(r, email) ? <AddReceipt entry={r} /> : null}
                        </TableCell>
                        <TableCell>{ADMIN_EXPENSE_HEADS.find((h) => h.key === r.head)?.label}</TableCell>
                        <TableCell className="text-right tabular-nums">{pkr.format(r.amount)}</TableCell>
                        <TableCell>
                          <form action={removeExpenseAction}>
                            <input type="hidden" name="month" value={r.date.slice(0, 7)} />
                            <input type="hidden" name="id" value={r.id} />
                            <Button type="submit" size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground">Remove</Button>
                          </form>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={4} className="font-medium">Total of your list</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{pkr.format(sumOf(drafts))}</TableCell>
                      <TableCell />
                    </TableRow>
                  </TableFooter>
                </Table>
                <form id="send-drafts" action={sendDraftsAction} className="mt-4 flex flex-wrap items-center gap-3">
                  <input type="hidden" name="month" value={month} />
                  <input type="hidden" name="pick" value="1" />
                  <Button type="submit">Send for approval</Button>
                  <span className="text-xs text-muted-foreground">Sends the ticked entries to Ata Sb in one go (all {drafts.length} are ticked to start, Rs {pkr.format(sumOf(drafts))}). Untick any to keep them here for later. Until sent, nobody else sees them.</span>
                </form>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}
    </Shell>
  );
}
