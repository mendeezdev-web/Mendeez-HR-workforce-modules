// HR > Pay items: what HR adds to or takes from each person's pay for a cycle (bonus, allowance, fine, advance
// recovery), items that repeat every month, loans and advances taken back in instalments, and the pay cuts the policy
// works out. These sit on top of the payroll file's net: the payslip shows both, and the file itself is never changed.
import type { HrEmployee } from "@/lib/types";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmployeeList, Flash, box, monthText, rs } from "@/components/hr/people-ui";
import { addPayItemAction, applyPolicyCutsAction, deletePayItemAction, saveLoanAction, saveRecurringAction, stopLoanAction, stopRecurringAction } from "@/lib/actions/hr-people";
import { loanState } from "@/lib/hr/pay";
import { getPayDoc, getRecurring } from "@/lib/live/hr-docs";
import { computeMonth } from "@/lib/live/hr-people";
import { HR_ADD_TYPES, HR_CUT_TYPES, WRAP } from "@/lib/constants";
import { cn } from "@/lib/utils";

/** `canEdit` false: finance reads the same figures without a form or button. */
export async function PayItems({ employees, period, e, ok, canEdit }: { employees: HrEmployee[]; period: string; e?: string; ok?: string; canEdit: boolean }) {
  const [doc, standing, month] = await Promise.all([getPayDoc(period), getRecurring(), computeMonth(period)]);
  const name = new Map(employees.map((x) => [String(x.id).trim(), x.name]));
  const who = (id: string) => name.get(id) || id;
  const back = `/hr?tab=payitems&period=${period}`;
  const hand = doc.items.filter((i) => i.source !== "policy");
  const cuts = month.rows.filter((r) => r.cut.amount > 0 || r.applied.length);
  const postedTotal = doc.items.filter((i) => i.source === "policy").reduce((s, i) => s + i.amount, 0);
  const previewTotal = month.rows.reduce((s, r) => s + r.cut.amount, 0);

  return (
    <div className="mt-4 grid gap-4">
      <Flash e={e} ok={ok} />
      <EmployeeList employees={employees} />

      <form action="/hr" className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value="payitems" />
        <div className="grid gap-1.5">
          <Label htmlFor="pi-period">Pay cycle</Label>
          <Input id="pi-period" name="period" type="month" defaultValue={period} className="w-44" />
        </div>
        <Button type="submit" variant="outline">Show</Button>
        <span className="text-xs text-muted-foreground">Items sit on top of the payroll file&apos;s net for {monthText(period)}. Each person sees theirs on My profile &gt; My pay. An item that waits on <Link href="/hr?tab=changes" className="underline">Pay approvals</Link> is not here yet.</span>
      </form>

      <div className="grid gap-4 lg:grid-cols-2">
        {canEdit ? <form action={addPayItemAction} className={cn(box, "grid content-start gap-3 p-4")}>
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="period" value={period} />
          <h2 className="text-sm font-medium">Add a pay item for {monthText(period)}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="a-emp">Employee ID</Label>
              <Input id="a-emp" name="employee_id" list="hr-employees" required maxLength={30} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="a-amount">Amount (Rs)</Label>
              <Input id="a-amount" name="amount" type="number" min={1} step="1" required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="a-type">Type</Label>
              <NativeSelect id="a-type" name="type" required defaultValue="Bonus" className="w-full">
                <optgroup label="Add to pay">
                  {HR_ADD_TYPES.map((t) => <option key={`a-${t}`} value={t}>{t}</option>)}
                </optgroup>
                <optgroup label="Take from pay">
                  {HR_CUT_TYPES.map((t) => <option key={`c-${t}`} value={t}>{t}</option>)}
                </optgroup>
              </NativeSelect>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="a-note">Note</Label>
            <Input id="a-note" name="note" maxLength={200} placeholder="What it is for" />
          </div>
          <p className="text-xs text-muted-foreground">The type decides whether it adds to pay or takes from it.</p>
          <Button type="submit" className="w-fit">Add</Button>
        </form> : null}

        <section className={cn(box, "p-4")}>
          <h2 className="text-sm font-medium">Added by HR for {monthText(period)} ({hand.length})</h2>
          {hand.length ? (
            <Table className="mt-2">
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Rs</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {hand.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell><Link href={`/hr/person/${encodeURIComponent(i.employee_id)}?tab=pay&period=${period}`} className="hover:underline">{who(i.employee_id)}</Link></TableCell>
                    <TableCell>{i.type}<span className="block text-xs text-muted-foreground">{i.note || i.by}</span></TableCell>
                    <TableCell className={cn("text-right tabular-nums", i.kind === "cut" ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")}>{i.kind === "cut" ? "−" : "+"}{rs(i.amount)}</TableCell>
                    <TableCell>
                      {canEdit ? <form action={deletePayItemAction}>
                        <input type="hidden" name="back" value={back} />
                        <input type="hidden" name="period" value={period} />
                        <input type="hidden" name="id" value={i.id} />
                        <Button type="submit" size="sm" variant="ghost">Remove</Button>
                      </form> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <p className="mt-2 text-sm text-muted-foreground">Nothing added by hand for this cycle.</p>}
        </section>
      </div>

      <section className={cn(box, "p-4")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium">Pay cuts from the policy, {monthText(period)}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Worked out from the month sheet, or the payroll file&apos;s absent days when nothing was recorded for the person. Late days are never in it. Check them, then post. {month.fromLatest ? "This month has no payroll file yet: the latest file's people and pay are used. " : "The payroll file may already hold a penalty for some of these people: compare before you post. "}
              Posting again replaces the policy cuts, never doubles them.
            </p>
          </div>
          {canEdit ? <form action={applyPolicyCutsAction}>
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="period" value={period} />
            <Button type="submit" disabled={!previewTotal && !postedTotal}>Post these cuts ({rs(previewTotal)})</Button>
          </form> : null}
        </div>
        {postedTotal ? <p className="mt-2 text-xs text-muted-foreground">Already posted for this cycle: {rs(postedTotal)}.</p> : null}
        <div className={WRAP}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Half</TableHead>
                <TableHead className="text-right">Absent</TableHead>
                <TableHead className="text-right">Unpaid leave</TableHead>
                <TableHead>From</TableHead>
                <TableHead className="text-right">Days cut</TableHead>
                <TableHead className="text-right">Cut</TableHead>
                <TableHead>Posted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cuts.map((r) => {
                const id = String(r.e.id).trim();
                const posted = r.applied.reduce((s, i) => s + i.amount, 0);
                return (
                  <TableRow key={id}>
                    <TableCell><Link href={`/hr/person/${encodeURIComponent(id)}?tab=attendance&month=${period}`} className="font-medium hover:underline">{r.e.name}</Link><span className="block text-xs text-muted-foreground">{id} · gross {rs(r.e.gross)}</span></TableCell>
                    <TableCell className="text-right tabular-nums">{r.counts.half || "–"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.counts.absent || "–"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.counts.leave_unpaid || "–"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.counts.from}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.cut.days || "–"}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{rs(r.cut.amount)}{r.cut.capped ? <Badge variant="outline" className="ml-1">capped</Badge> : null}</TableCell>
                    <TableCell className="text-xs">{posted ? (posted === r.cut.amount ? <span className="text-muted-foreground">{rs(posted)}</span> : <span className="text-amber-700">{rs(posted)}: differs</span>) : "–"}</TableCell>
                  </TableRow>
                );
              })}
              {!cuts.length ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No cuts for this month under the policy.</TableCell></TableRow> : null}
            </TableBody>
          </Table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={cn(box, "grid content-start gap-3 p-4")}>
          <h2 className="text-sm font-medium">Every month (allowance, regular deduction)</h2>
          {canEdit ? <form action={saveRecurringAction} className="grid gap-3">
            <input type="hidden" name="back" value={back} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label htmlFor="r-emp">Employee ID</Label><Input id="r-emp" name="employee_id" list="hr-employees" required maxLength={30} /></div>
              <div className="grid gap-1.5"><Label htmlFor="r-amount">Amount (Rs)</Label><Input id="r-amount" name="amount" type="number" min={1} required /></div>
                            <div className="grid gap-1.5">
                <Label htmlFor="r-type">Type</Label>
                <NativeSelect id="r-type" name="type" required defaultValue="Allowance" className="w-full">
                  <optgroup label="Add to pay">{HR_ADD_TYPES.map((t) => <option key={`a-${t}`} value={t}>{t}</option>)}</optgroup>
                  <optgroup label="Take from pay">{HR_CUT_TYPES.map((t) => <option key={`c-${t}`} value={t}>{t}</option>)}</optgroup>
                </NativeSelect>
              </div>
              <div className="grid gap-1.5"><Label htmlFor="r-from">From</Label><Input id="r-from" name="from" type="month" required defaultValue={period} /></div>
              <div className="grid gap-1.5"><Label htmlFor="r-to">Until (empty = until stopped)</Label><Input id="r-to" name="to" type="month" /></div>
            </div>
            <Input name="note" maxLength={200} placeholder="Note, e.g. fuel allowance" aria-label="Note" />
            <Button type="submit" variant="outline" className="w-fit">Add monthly item</Button>
          </form> : null}
          {standing.items.length ? (
            <ul className="grid gap-2 text-sm">
              {standing.items.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {who(r.employee_id)}: {r.kind === "cut" ? "−" : "+"}{rs(r.amount)} {r.type}
                    <span className="block text-xs text-muted-foreground">{r.from}{r.to ? ` to ${r.to}` : " onward"}{r.note ? ` · ${r.note}` : ""}</span>
                  </span>
                  {!r.to || r.to >= period ? canEdit && (
                    <form action={stopRecurringAction} className="flex items-center gap-1">
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="last" value={prevMonth(period)} />
                      <Button type="submit" size="sm" variant="outline">Stop from {period}</Button>
                    </form>
                  ) : <span className="text-xs text-muted-foreground">Stopped</span>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">None yet.</p>}
        </section>

        <section className={cn(box, "grid content-start gap-3 p-4")}>
          <h2 className="text-sm font-medium">Loans and advances</h2>
          {canEdit ? <form action={saveLoanAction} className="grid gap-3">
            <input type="hidden" name="back" value={back} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label htmlFor="l-emp">Employee ID</Label><Input id="l-emp" name="employee_id" list="hr-employees" required maxLength={30} /></div>
              <div className="grid gap-1.5">
                <Label htmlFor="l-kind">Kind</Label>
                <NativeSelect id="l-kind" name="kind" defaultValue="advance" className="w-full">
                  <NativeSelectOption value="advance">Salary advance</NativeSelectOption>
                  <NativeSelectOption value="loan">Loan</NativeSelectOption>
                </NativeSelect>
              </div>
              <div className="grid gap-1.5"><Label htmlFor="l-total">Total (Rs)</Label><Input id="l-total" name="total" type="number" min={1} required /></div>
              <div className="grid gap-1.5"><Label htmlFor="l-inst">Taken each month (Rs)</Label><Input id="l-inst" name="instalment" type="number" min={1} required /></div>
              <div className="grid gap-1.5"><Label htmlFor="l-start">First instalment</Label><Input id="l-start" name="start" type="month" required defaultValue={period} /></div>
            </div>
            <Input name="note" maxLength={200} placeholder="Note" aria-label="Note" />
            <Button type="submit" variant="outline" className="w-fit">Save</Button>
          </form> : null}
          {standing.loans.length ? (
            <ul className="grid gap-2 text-sm">
              {standing.loans.map((l) => {
                const s = loanState(l, period);
                return (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {who(l.employee_id)}: {l.kind === "loan" ? "Loan" : "Advance"} {rs(l.total)}, {rs(l.instalment)} a month from {l.start}
                      <span className="block text-xs text-muted-foreground">{s.done ? (s.left > 0 ? `Stopped, ${rs(s.left)} not taken` : "Fully taken") : `This month ${rs(s.due)} · ${rs(s.left)} left after it`}{l.note ? ` · ${l.note}` : ""}</span>
                    </span>
                    {!s.done && canEdit ? (
                      <form action={stopLoanAction}>
                        <input type="hidden" name="back" value={back} />
                        <input type="hidden" name="id" value={l.id} />
                        <input type="hidden" name="last" value={prevMonth(period)} />
                        <Button type="submit" size="sm" variant="outline">Stop from {period}</Button>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-sm text-muted-foreground">None yet.</p>}
          <p className="text-xs text-muted-foreground">The instalment shows as a cut on each person&apos;s payslip every month until the total is taken.</p>
        </section>
      </div>
    </div>
  );
}

function prevMonth(ym: string): string {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 2, 1));
  return d.toISOString().slice(0, 7);
}
