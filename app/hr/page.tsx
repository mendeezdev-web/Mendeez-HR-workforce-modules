import { Info } from "@/components/info";
import { Changes } from "./_changes";
import { CheckIns } from "./_checkins";
import { Issues } from "./_issues";
import { MonthSheet } from "./_attendance";
import { PayItems } from "./_payitems";
import { Phones } from "./_phones";
import { Policies } from "./_policy";
import { Requests } from "./_requests";
import { HR_LEAVE_REASONS, HR_TABS, SEVERITY_TONE } from "@/lib/constants";
import type { Filter, HrBankMasked, HrBankRevealLog, HrEmployee, HrEntryTab, HrLeaver, HrSnapshot, Tab } from "@/lib/types";
import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Disclosure } from "@/components/disclosure";
import { cn } from "cn";
import { approvesPhones, getHr, hrFullAccess, hrTabsFor } from "@/lib/live/hr";
import { BankReveal } from "@/components/hr/bank-reveal";
import { TabEntry } from "@/components/hr/tab-entry";
import { revealBankAction } from "@/lib/actions/hr-bank";
import { getHrBank, recentBankReveals } from "@/lib/live/hr-bank";
import { getHrLeavers } from "@/lib/live/hr-leavers";
import { markLeft, restoreActive } from "@/lib/actions/hr-leavers";
import { requireModule } from "@/lib/access";
import { LinkTabs } from "@/components/link-tabs";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

const SORTS: Record<string, [string, (a: HrEmployee, b: HrEmployee) => number]> = {
  "gross-desc": ["Gross, high to low", (a, b) => b.gross - a.gross],
  "gross-asc": ["Gross, low to high", (a, b) => a.gross - b.gross],
  "late-desc": ["Late days, most first", (a, b) => (b.att_days_late || 0) - (a.att_days_late || 0)],
  "tenure-desc": ["Tenure, longest first", (a, b) => (b.tenure_years || 0) - (a.tenure_years || 0)],
  "tenure-asc": ["Tenure, shortest first", (a, b) => (a.tenure_years || 0) - (b.tenure_years || 0)],
};

const rs = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : num.format(Math.round(n)));
const dash = (n: number | null | undefined) => (n ? num.format(Math.round(n)) : "—");

function monthLabel(period: string) {
  if (!/^\d{4}-\d{2}$/.test(period)) return period;
  return new Date(period + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
}

function Tile({ label, value, sub, tone = "" }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
        {sub ? <p className="mt-1 text-sm text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}

// the card a table sits in
function TableCard({ children }: { children: React.ReactNode }) {
  return (
    <Card className="mt-2 py-0">
      <CardContent className="px-0">{children}</CardContent>
    </Card>
  );
}

// the tab's form and CSV upload: they change the cycle on screen (components/hr/tab-entry.tsx)
function Entry({ tab, period }: { tab: HrEntryTab; period: string }) {
  return (
    <div className="mt-4 flex justify-end">
      <TabEntry tab={tab} period={period} periodLabel={monthLabel(period)} />
    </div>
  );
}

function TabBar({ active, tabs }: { active: Tab; tabs: Set<Tab> }) {
  return (
    <LinkTabs
      label="HR tabs"
      items={HR_TABS.filter((t) => tabs.has(t.key)).map((t) => ({ href: t.key === "overview" ? "/hr" : `/hr?tab=${t.key}`, label: t.label, current: t.key === active }))}
    />
  );
}

// company totals only: shown to everyone who opens HR
function Totals({ d, full }: { d: HrSnapshot; full: boolean }) {
  const period = d.meta.latest_period || "";
  const k = d.kpi;
  const delta = k.headcount_delta ?? null;
  const depts = d.department_monthly.filter((r) => r.period === period).sort((a, b) => b.cost - a.cost);
  const branches = d.branch_monthly.filter((r) => r.period === period).sort((a, b) => b.gross - a.gross);
  return (
    <>
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Active headcount" value={rs(k.active_headcount)} sub={delta == null ? undefined : delta === 0 ? "flat on the cycle before" : `${delta > 0 ? "+" : ""}${delta} on the cycle before`} />
        <Tile label={`Monthly gross (${monthLabel(period)})`} value={`Rs ${rs(k.monthly_gross_pkr)}`} />
        <Tile label={`Monthly net (${monthLabel(period)})`} value={`Rs ${rs(k.monthly_net_pkr)}`} />
        <Tile label="Exits in 12 months" value={rs(k.ytd_exits)} sub={k.ytd_fnf_paid_pkr != null ? `Rs ${rs(k.ytd_fnf_paid_pkr)} final settlements paid` : undefined} tone="text-orange-700" />
        {full ? (
          <>
            <Tile label="Red flags" value={rs(k.red_flag_count)} sub={k.critical_flags != null ? `${k.critical_flags} critical` : undefined} tone="text-red-700" />
            <Tile label="Salary outliers" value={num.format(d.salary_outliers.length)} sub="against the role median" tone="text-amber-700" />
          </>
        ) : null}
      </section>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Headcount and pay, last 12 cycles</h2>
      <TableCard>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Cycle</TableHead>
              <TableHead className="text-right">Headcount</TableHead>
              <TableHead className="text-right">Gross</TableHead>
              <TableHead className="text-right">Net</TableHead>
              <TableHead className="text-right">Overtime</TableHead>
              <TableHead className="text-right">Penalties</TableHead>
              <TableHead className="text-right">Advances</TableHead>
              <TableHead className="text-right">Loans</TableHead>
              <TableHead className="text-right">Absent days</TableHead>
              <TableHead className="text-right">Exits</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.monthly_trend.map((m) => {
              const exits = d.fnf_monthly.find((f) => f.period === m.period);
              return (
                <TableRow key={m.period}>
                  <TableCell>{monthLabel(m.period)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(m.headcount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(m.gross)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(m.net)}</TableCell>
                  <TableCell className="text-right tabular-nums">{dash(m.ot_amount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{dash(m.penalty)}</TableCell>
                  <TableCell className="text-right tabular-nums">{dash(m.advance)}</TableCell>
                  <TableCell className="text-right tabular-nums">{dash(m.loan)}</TableCell>
                  <TableCell className="text-right tabular-nums">{dash(m.absent_days)}</TableCell>
                  <TableCell className="text-right tabular-nums">{exits ? num.format(exits.exits) : "—"}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableCard>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Cost by department ({monthLabel(period)})</h2>
          <TableCard>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Department</TableHead>
                  <TableHead className="text-right">Rs</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {depts.map((r) => (
                  <TableRow key={r.department}>
                    <TableCell>{r.department}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(r.cost)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        </section>
        <section>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Gross by branch ({monthLabel(period)})</h2>
          <TableCard>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Branch</TableHead>
                  <TableHead className="text-right">Headcount</TableHead>
                  <TableHead className="text-right">Rs</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {branches.map((r) => (
                  <TableRow key={r.branch}>
                    <TableCell>{r.branch}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(r.headcount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(r.gross)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        </section>
      </div>
    </>
  );
}

function Overview({ d }: { d: HrSnapshot }) {
  const top = d.salary_outliers[0];
  const ot = d.monthly_trend.reduce((s, m) => s + (m.ot_amount || 0), 0);
  const pen = d.monthly_trend.reduce((s, m) => s + (m.penalty || 0), 0);
  const first = d.monthly_trend[0];
  const last = d.monthly_trend[d.monthly_trend.length - 1];
  return (
    <>
      <Totals d={d} full />
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardContent>
            <section>
              <h2 className="text-sm font-medium">Where to look first</h2>
              <ul className="mt-2 grid gap-2 text-sm">
                {top ? (
                  <li>
                    <b>Salary outlier:</b> {top.name} ({top.designation}) is {top.gap_pct > 0 ? "+" : ""}{top.gap_pct}% against the peer median (Rs {rs(top.peer_median)}).
                    {d.salary_outliers.length > 1 ? ` ${d.salary_outliers.length - 1} more on the Workforce tab.` : ""}
                  </li>
                ) : null}
                <li><b>Overtime, 12 cycles:</b> Rs {rs(ot)}.</li>
                <li><b>Penalties, 12 cycles:</b> Rs {rs(pen)}.</li>
                {d.kpi.ytd_exits != null && d.kpi.active_headcount ? (
                  <li><b>Exits:</b> {d.kpi.ytd_exits} in 12 months on a headcount of {d.kpi.active_headcount}.</li>
                ) : null}
                {first && last ? <li><b>Headcount:</b> {first.headcount} ({monthLabel(first.period)}) to {last.headcount} ({monthLabel(last.period)}).</li> : null}
              </ul>
            </section>
          </CardContent>
        </Card>
        <section>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Recent exits and final settlements</h2>
          <TableCard>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cycle</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Net paid</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.fnf_recent.map((f, i) => (
                  <TableRow key={`${f.employee_id}-${i}`}>
                    <TableCell>{monthLabel(f.period)}</TableCell>
                    <TableCell>{f.name}</TableCell>
                    <TableCell className="text-muted-foreground">{f.designation}</TableCell>
                    <TableCell className="text-muted-foreground">{f.location || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(f.net_pay)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        </section>
      </div>
    </>
  );
}

/** Today in Pakistan (YYYY-MM-DD). The page renders once per request on the server. */
function pktToday() {
  return new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
}

function Workforce({ d, f, page, period, left }: { d: HrSnapshot; f: Filter; page: number; period: string; left: Record<string, HrLeaver> }) {
  // the active staff: everyone on the payroll file whom HR has not marked as left
  const active = d.employees.filter((e) => !left[e.id]);
  const gone = d.employees.length - active.length;
  const branches = [...new Set(active.map((e) => e.branch).filter(Boolean))].sort();
  const depts = [...new Set(active.map((e) => e.department).filter(Boolean))].sort();
  const needle = f.q.toLowerCase();
  const today = pktToday();
  const list = active
    .filter((e) => (!f.branch || e.branch === f.branch) && (!f.dept || e.department === f.dept))
    .filter((e) => !needle || `${e.name} ${e.id} ${e.designation}`.toLowerCase().includes(needle))
    .sort(SORTS[f.sort][1]);
  const rows = slicePage(list, page);
  return (
    <>
      <Entry tab="workforce" period={period} />
      <form action="/hr" className="mt-2 flex flex-wrap items-center gap-2">
        <input type="hidden" name="tab" value="workforce" />
        <Input name="q" defaultValue={f.q} placeholder="Name, ID or role" className="h-9 w-56" />
        <NativeSelect name="branch" defaultValue={f.branch} className="[&>select]:h-9">
          <NativeSelectOption value="">All branches</NativeSelectOption>
          {branches.map((b) => <NativeSelectOption key={b} value={b}>{b}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="dept" defaultValue={f.dept} className="[&>select]:h-9">
          <NativeSelectOption value="">All departments</NativeSelectOption>
          {depts.map((x) => <NativeSelectOption key={x} value={x}>{x}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="sort" defaultValue={f.sort} className="[&>select]:h-9">
          {Object.entries(SORTS).map(([k, [label]]) => <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>)}
        </NativeSelect>
        <Button type="submit" size="sm">Show</Button>
        <span className="text-sm text-muted-foreground">
          {list.length} of {active.length} active
          {gone ? <> · <Link href="/hr?tab=left" className="underline underline-offset-2">{gone} marked as left</Link> still on this payroll file</> : null}
        </span>
      </form>
      <TableCard>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Designation</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>Department</TableHead>
              <TableHead className="text-right">Tenure</TableHead>
              <TableHead className="text-right">Gross</TableHead>
              <TableHead className="text-right">Net</TableHead>
              <TableHead className="text-right">Leave left</TableHead>
              <TableHead className="text-right">Late days</TableHead>
              <TableHead>Left?</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-muted-foreground">{e.id}</TableCell>
                <TableCell className="font-medium"><Link href={`/hr/person/${encodeURIComponent(String(e.id))}`} className="hover:underline">{e.name}</Link></TableCell>
                <TableCell className="text-muted-foreground">{e.designation}</TableCell>
                <TableCell>{e.branch}</TableCell>
                <TableCell>{e.department}</TableCell>
                <TableCell className="text-right tabular-nums">{e.tenure_years ? `${e.tenure_years}y` : "—"}</TableCell>
                <TableCell className="text-right tabular-nums font-medium">{rs(e.gross)}</TableCell>
                <TableCell className="text-right tabular-nums">{rs(e.net)}</TableCell>
                <TableCell className={`text-right tabular-nums ${e.leave_balance != null && e.leave_balance <= 5 ? "font-medium text-red-700" : ""}`}>{e.leave_balance ?? "—"}</TableCell>
                <TableCell className={`text-right tabular-nums ${e.att_days_late >= 6 ? "font-semibold text-red-700" : e.att_days_late >= 3 ? "text-amber-700" : ""}`}>{e.att_days_late || "—"}</TableCell>
                <TableCell>
                  <Disclosure summary="Mark as left" triggerClassName="py-0 font-normal whitespace-nowrap text-muted-foreground underline underline-offset-2" contentClassName="px-1 pt-2 pb-1">
                    <form action={markLeft} className="grid w-60 gap-2">
                      <input type="hidden" name="id" value={e.id} />
                      <Label className="grid justify-items-stretch gap-1 text-xs leading-normal font-normal text-muted-foreground">
                        Last working day
                        <Input type="date" name="left" required max={today} defaultValue={today} className="h-8" />
                      </Label>
                      <Label className="grid justify-items-stretch gap-1 text-xs leading-normal font-normal text-muted-foreground">
                        Reason
                        <NativeSelect name="reason" required defaultValue="Resigned" className="w-full">
                          {HR_LEAVE_REASONS.map((r) => <NativeSelectOption key={r} value={r}>{r}</NativeSelectOption>)}
                        </NativeSelect>
                      </Label>
                      <Input name="note" maxLength={300} placeholder="Note (optional)" className="h-8" />
                      <Button type="submit" size="sm" variant="outline">Remove {e.name.split(" ")[0]} from active staff</Button>
                    </form>
                  </Disclosure>
                </TableCell>
              </TableRow>
            ))}
            {rows.total === 0 ? <TableRow><TableCell colSpan={11} className="text-muted-foreground">Nobody matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </TableCard>
      <Pager {...rows} href={(n) => pageHref("/hr", { tab: "workforce", q: f.q || undefined, branch: f.branch || undefined, dept: f.dept || undefined, sort: f.sort === "gross-desc" ? undefined : f.sort }, n)} />
      {d.salary_outliers.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Salary outliers against the role median</h2>
          <TableCard>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Designation</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead className="text-right">Salary</TableHead>
                  <TableHead className="text-right">Peer median</TableHead>
                  <TableHead className="text-right">Gap</TableHead>
                  <TableHead className="text-right">Peers</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.salary_outliers.map((o) => (
                  <TableRow key={o.employee_id}>
                    <TableCell>{o.name}</TableCell>
                    <TableCell className="text-muted-foreground">{o.designation}</TableCell>
                    <TableCell>{o.branch}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(o.their_salary)}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(o.peer_median)}</TableCell>
                    <TableCell className="text-right tabular-nums">{o.gap_pct > 0 ? "+" : ""}{o.gap_pct}%</TableCell>
                    <TableCell className="text-right tabular-nums">{o.peer_count}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        </>
      ) : null}
    </>
  );
}

/** What a mark-as-left or put-back save did, from the ?e= flag the action sends back. */
const LEFT_NOTICE: Record<string, string> = {
  "left-saved": "Removed from the active staff. Their record is on the Left the company tab.",
  "left-restored": "Put back on the active staff.",
  "left-date": "Not saved: give the last working day, today or earlier.",
  "left-reason": "Not saved: pick a reason.",
  "left-missing": "Not saved: that person is not on this payroll file (or was already put back). Reload the page.",
  "left-busy": "Not saved: someone else changed the list at the same moment. Try again.",
  "left-save": "Not saved: the list could not be stored. Try again in a minute.",
  "left-hr-only": "Only HR can change who has left.",
};

function LeftNotice({ flag, who }: { flag?: string; who?: string }) {
  const text = flag ? LEFT_NOTICE[flag] : "";
  if (!text) return null;
  const good = flag === "left-saved" || flag === "left-restored";
  return (
    <Alert variant={good ? "success" : "warning"} className="mt-3">
      <AlertDescription className="text-inherit">{who && flag === "left-saved" ? `${who}: ` : ""}{text}</AlertDescription>
    </Alert>
  );
}

// Everyone HR marked as left, newest first, with the record kept from when they were marked. Put back undoes a mistake.
function LeftCompany({ d, left }: { d: HrSnapshot; left: Record<string, HrLeaver> }) {
  const onFile = new Set(d.employees.map((e) => e.id));
  const rows = Object.values(left).sort((a, b) => b.left.localeCompare(a.left) || a.name.localeCompare(b.name));
  return (
    <>
      <p className="mt-3 text-sm text-muted-foreground">
        Staff HR has removed from the active list. Their record stays here as it was on the payroll file when they were marked. Mark someone on the Workforce tab. {rows.length} {rows.length === 1 ? "person" : "people"}.
      </p>
      <TableCard>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Designation</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>Department</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead>Last day</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead className="text-right">Last gross</TableHead>
              <TableHead>Marked by</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l) => (
              <TableRow key={l.id} className="align-top">
                <TableCell className="text-muted-foreground">{l.id}</TableCell>
                <TableCell className="font-medium">
                  {l.name}
                  {onFile.has(l.id) ? <span className="block text-xs font-normal text-amber-700">still on this payroll file</span> : null}
                </TableCell>
                <TableCell className="text-muted-foreground">{l.record.designation}</TableCell>
                <TableCell>{l.record.branch}</TableCell>
                <TableCell>{l.record.department}</TableCell>
                <TableCell className="tabular-nums">{l.record.doj || "—"}</TableCell>
                <TableCell className="tabular-nums">{l.left}</TableCell>
                <TableCell>
                  {l.reason}
                  {l.note ? <span className="block max-w-56 text-xs text-muted-foreground">{l.note}</span> : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">{rs(l.record.gross)}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{l.by}<span className="block">{l.at.slice(0, 10)}</span></TableCell>
                <TableCell>
                  <form action={restoreActive}>
                    <input type="hidden" name="id" value={l.id} />
                    <Button type="submit" size="sm" variant="ghost">Put back</Button>
                  </form>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 ? <TableRow><TableCell colSpan={11} className="text-muted-foreground">Nobody is marked as left yet.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </TableCard>
    </>
  );
}

// Who opened a whole account number, newest first. Names only: the log never holds the numbers.
function Reveals({ log }: { log: HrBankRevealLog[] | null }) {
  return (
    <section className="mt-6">
      <h2 className="text-sm font-medium">Bank account reveals</h2>
      {log == null ? (
        <p className="mt-1 text-sm text-muted-foreground">The reveal log could not be read right now.</p>
      ) : !log.length ? (
        <p className="mt-1 text-sm text-muted-foreground">Nobody has opened an account number yet.</p>
      ) : (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Opened by</TableHead>
                <TableHead>Employee</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {log.map((r, i) => (
                <TableRow key={`${r.revealed_at}-${i}`}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {new Date(r.revealed_at).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </TableCell>
                  <TableCell>{r.revealed_by_name || r.revealed_by}</TableCell>
                  <TableCell>
                    {r.employee_name} <span className="text-muted-foreground">({r.employee_id})</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      )}
    </section>
  );
}

function Payroll({ d, page, bank, reveals, period, canEdit }: { canEdit: boolean; d: HrSnapshot; page: number; bank: Map<string, HrBankMasked> | null; reveals: HrBankRevealLog[] | null; period: string }) {
  const t = d.employees.reduce(
    (a, e) => ({ gross: a.gross + (e.gross || 0), net: a.net + (e.net || 0), ded: a.ded + (e.penalty || 0) + (e.loan || 0) + (e.advance || 0), ot: a.ot + (e.ot_amount || 0) }),
    { gross: 0, net: 0, ded: 0, ot: 0 },
  );
  const rows = slicePage([...d.employees].sort((a, b) => a.name.localeCompare(b.name)), page);
  return (
    <>
      {canEdit ? <Entry tab="payroll" period={period} /> : null}
      <section className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Tile label="Headcount" value={num.format(d.employees.length)} />
        <Tile label="Gross" value={`Rs ${rs(t.gross)}`} />
        <Tile label="Deductions" value={`Rs ${rs(t.ded)}`} sub="penalties, advances and loans" />
        <Tile label="Overtime" value={`Rs ${rs(t.ot)}`} />
        <Tile label="Net payable" value={`Rs ${rs(t.net)}`} tone="text-emerald-700" />
      </section>
      <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">This shows the calculated payroll for the cycle. Navaid prepares the bank file from the source Excel, as before. {bank ? " Bank details are shown to the HR role only. Show opens the whole account number, and every opening is logged below." : " Bank details are for the HR role only."}</Info></p>
      <TableCard>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead className="text-right">Gross</TableHead>
              <TableHead className="text-right">Overtime</TableHead>
              <TableHead className="text-right">Penalty</TableHead>
              <TableHead className="text-right">Advance</TableHead>
              <TableHead className="text-right">Loan</TableHead>
              <TableHead className="text-right">Net</TableHead>
              {bank ? <TableHead>Bank</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-muted-foreground">{e.id}</TableCell>
                <TableCell className="font-medium"><Link href={`/hr/person/${encodeURIComponent(String(e.id))}?tab=pay`} className="hover:underline">{e.name}</Link></TableCell>
                <TableCell className="text-muted-foreground">{e.designation}</TableCell>
                <TableCell>{e.branch}</TableCell>
                <TableCell className="text-right tabular-nums">{rs(e.gross)}</TableCell>
                <TableCell className="text-right tabular-nums">{dash(e.ot_amount)}</TableCell>
                <TableCell className={`text-right tabular-nums ${e.penalty ? "text-red-700" : ""}`}>{dash(e.penalty)}</TableCell>
                <TableCell className={`text-right tabular-nums ${e.advance ? "text-amber-700" : ""}`}>{dash(e.advance)}</TableCell>
                <TableCell className={`text-right tabular-nums ${e.loan ? "text-amber-700" : ""}`}>{dash(e.loan)}</TableCell>
                <TableCell className="text-right tabular-nums font-medium text-emerald-700">{rs(e.net)}</TableCell>
                {bank ? (
                  <TableCell>
                    {bank.get(String(e.id)) ? (
                      <BankReveal id={String(e.id)} bank={bank.get(String(e.id))!} run={revealBankAction} />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableCard>
      <Pager {...rows} href={(n) => pageHref("/hr", { tab: "payroll" }, n)} />
      {canEdit ? <Reveals log={reveals} /> : null}
    </>
  );
}

function Leave({ d, period }: { d: HrSnapshot; period: string }) {
  const low = d.employees.filter((e) => e.leave_balance != null && e.leave_balance <= 5).sort((a, b) => (a.leave_balance ?? 0) - (b.leave_balance ?? 0));
  const late = d.employees.filter((e) => e.att_days_late).sort((a, b) => b.att_days_late - a.att_days_late).slice(0, 20);
  return (
    <>
    <Entry tab="leave" period={period} />
    <div className="mt-2 grid gap-6 lg:grid-cols-2">
      <section>
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Low leave balance (5 days or less)</h2>
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Left</TableHead>
                <TableHead className="text-right">Entitled</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {low.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{e.name}</TableCell>
                  <TableCell>{e.branch}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium text-red-700">{e.leave_balance}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{e.leave_entitlement ?? "—"}</TableCell>
                </TableRow>
              ))}
              {low.length === 0 ? <TableRow><TableCell colSpan={4} className="text-muted-foreground">Nobody is that low.</TableCell></TableRow> : null}
            </TableBody>
          </Table>
        </TableCard>
      </section>
      <section>
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Most late days ({monthLabel(d.meta.latest_period || "")})</h2>
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Late days</TableHead>
                <TableHead className="text-right">Hours late</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {late.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{e.name}</TableCell>
                  <TableCell>{e.branch}</TableCell>
                  <TableCell className={`text-right tabular-nums ${e.att_days_late >= 6 ? "font-semibold text-red-700" : "text-amber-700"}`}>{e.att_days_late}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.att_total_late_mins ? (e.att_total_late_mins / 60).toFixed(1) : "—"}</TableCell>
                </TableRow>
              ))}
              {late.length === 0 ? <TableRow><TableCell colSpan={4} className="text-muted-foreground">No late days recorded.</TableCell></TableRow> : null}
            </TableBody>
          </Table>
        </TableCard>
      </section>
    </div>
    </>
  );
}

function Flags({ d, period }: { d: HrSnapshot; period: string }) {
  const count = (s: string) => d.red_flags.filter((f) => f.severity === s).length;
  return (
    <>
      <Entry tab="flags" period={period} />
      <p className="mt-2 text-sm text-muted-foreground">
        {d.meta.source === "upload" && !d.red_flags.length
          ? `Red flags are not rebuilt from an uploaded payroll month, so ${monthLabel(d.meta.latest_period || "")} has none listed until they are added here.`
          : d.meta.source === "upload"
            ? `Added by hand for ${monthLabel(d.meta.latest_period || "")} · Critical ${count("Critical")} · High ${count("High")} · Medium ${count("Medium")}`
          : `Found in the ${monthLabel(d.meta.latest_period || "")} data · Critical ${count("Critical")} · High ${count("High")} · Medium ${count("Medium")}`}
      </p>
      <ul className="mt-2 grid gap-2">
        {d.red_flags.map((f, i) => (
          <li key={`${f.flag_id}-${f.employee_id}-${i}`}>
            <Alert className={cn("rounded-md border-0 border-l-4 p-3", SEVERITY_TONE[f.severity] || "border-neutral-400 bg-card")}>
              <AlertDescription className="text-inherit">
                <div className="flex justify-between gap-3">
                  <p className="font-medium">{f.flag_name} · {f.name}{f.employee_id ? ` (${f.employee_id})` : ""}</p>
                  <p className="text-xs font-semibold uppercase">{f.severity}</p>
                </div>
                <p className="mt-1 text-xs"><b>Evidence:</b> {f.evidence}</p>
                <p className="mt-1 text-xs"><b>Recommended:</b> {f.recommended_action}</p>
                {f.branch ? <p className="mt-1 text-xs opacity-70">Branch: {f.branch}</p> : null}
              </AlertDescription>
            </Alert>
          </li>
        ))}
      </ul>
    </>
  );
}

function Roadmap({ d, period }: { d: HrSnapshot; period: string }) {
  return (
    <>
      <Entry tab="roadmap" period={period} />
      <p className="mt-2 text-sm text-muted-foreground"><Info label="How this works">Show, then recommend, then automate. Hire, fire, final settlement, increment and promotion always stay with a person.</Info></p>
      <TableCard>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>HR task</TableHead>
              <TableHead>v1, show</TableHead>
              <TableHead>v2, recommend</TableHead>
              <TableHead>v3, automate</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.automation_roadmap.map((r) => (
              <TableRow key={r.task}>
                <TableCell className="font-medium">{r.task}</TableCell>
                <TableCell className="text-xs">{r.v1}</TableCell>
                <TableCell className="text-xs">{r.v2}</TableCell>
                <TableCell className={`text-xs ${r.v3.includes("PERMANENT") ? "font-semibold text-red-700" : ""}`}>{r.v3}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableCard>
    </>
  );
}

export default async function HrPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; branch?: string; dept?: string; sort?: string; page?: string; e?: string; who?: string; day?: string; ok?: string; period?: string; month?: string; year?: string; status?: string }> }) {
  // Payroll figures: only people the HR screen is open to (a shop or other role is sent to its own home).
  const email = await requireModule("hr");
  const q = await searchParams;
  const hr = await getHr();
  const full = hrFullAccess(email);

  if (!hr.ok) {
    return (
      <Shell title="HR" email={email}>
        <p className="text-sm text-muted-foreground">{hr.reason} There is no live HR or TimeTrax connection yet.</p>
        {full ? (
          <p className="mt-3 text-sm">
            <Link href="/hr/upload" className="underline">Upload the month&apos;s payroll file</Link>
          </p>
        ) : null}
      </Shell>
    );
  }

  const d = hr.data;
  const uploaded = d.meta.source === "upload";
  const tabs = hrTabsFor(email);
  const tab: Tab = tabs.has(q.tab as Tab) ? (q.tab as Tab) : "overview";
  const cycle = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.period || "") ? q.period! : hr.period;
  const page = readPage(q.page);
  const filter: Filter = {
    q: String(q.q || "").slice(0, 60),
    branch: d.employees.some((e) => e.branch === q.branch) ? String(q.branch) : "",
    dept: d.employees.some((e) => e.department === q.dept) ? String(q.dept) : "",
    sort: SORTS[String(q.sort || "")] ? String(q.sort) : "gross-desc",
  };

  return (
    <Shell title="HR" email={email}>
      <p className="text-sm text-muted-foreground">Payroll cycle {monthLabel(hr.period)} ({d.meta.scope || "all staff"}),{" "}{uploaded ? `uploaded ${d.meta.generated_at || hr.importedAt} from ${d.meta.file || "the payroll file"}` : `from the payroll file the old dashboard showed, built ${d.meta.generated_at || "—"}`}. {uploaded ? ` Exits and final settlements are not in a payroll file: the exit list stops at ${monthLabel(d.fnf_monthly.at(-1)?.period || "") || "the old file"}.` : ""}{d.meta.edited_at ? ` Changed on this page ${d.meta.edited_at}${d.meta.edited_by ? ` by ${d.meta.edited_by}` : ""}.` : ""}{full ? (
          <>
            {" "}
            <Link href="/hr/upload" className="underline">Upload payroll</Link> · <Link href="/outlets/commission" className="underline">Commission</Link>
          </>
        ) : null} <Info>{" "}There is no live HR or TimeTrax connection, so this changes when HR uploads the next month. CNIC is not on this page, and bank details are for the HR role only.</Info></p>
      {full ? (
        <>
          <TabBar active={tab} tabs={tabs} />
          {tab === "workforce" || tab === "left" ? <LeftNotice flag={q.e} who={q.who?.slice(0, 60)} /> : null}
          {tab === "overview" ? <><Issues d={d} /><Overview d={d} /></> : null}
          {tab === "workforce" ? <Workforce d={d} f={filter} page={page} period={hr.period} left={(await getHrLeavers()).rows} /> : null}
          {tab === "left" ? <LeftCompany d={d} left={(await getHrLeavers()).rows} /> : null}
          {tab === "payroll" ? <Payroll d={d} page={page} bank={await getHrBank(email, hr.period)} reveals={await recentBankReveals()} period={hr.period} canEdit /> : null}
          {tab === "leave" ? <Leave d={d} period={hr.period} /> : null}
          {tab === "flags" ? <Flags d={d} period={hr.period} /> : null}
          {tab === "roadmap" ? <Roadmap d={d} period={hr.period} /> : null}
          {tab === "payitems" ? <PayItems employees={d.employees} period={cycle} e={q.e} ok={q.ok} canEdit /> : null}
          {tab === "changes" ? <Changes me={email} e={q.e} ok={q.ok} /> : null}
          {tab === "phones" ? <Phones me={email} decide={approvesPhones(email)} e={q.e} ok={q.ok} /> : null}
          {tab === "requests" ? <Requests employees={d.employees} year={q.year} status={q.status} e={q.e} ok={q.ok} /> : null}
          {tab === "attendance" ? <MonthSheet employees={d.employees} month={/^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || "") ? q.month! : pktToday().slice(0, 7)} q={q.q} e={q.e} ok={q.ok} /> : null}
          {tab === "policy" ? <Policies e={q.e} ok={q.ok} /> : null}
          {tab === "checkins" ? <CheckIns me={email} day={q.day} e={q.e} ok={q.ok} employees={d.employees} /> : null}
        </>
      ) : (
        <>
          {tabs.size > 1 ? <TabBar active={tab} tabs={tabs} /> : null}
          {tab === "payroll" ? <Payroll d={d} page={page} bank={null} reveals={null} period={hr.period} canEdit={false} /> : null}
          {tab === "payitems" ? <PayItems employees={d.employees} period={cycle} canEdit={false} /> : null}
          {tab === "changes" ? <Changes me={email} e={q.e} ok={q.ok} /> : null}
          {tab === "phones" ? <Phones me={email} decide e={q.e} ok={q.ok} /> : null}
          {tab === "overview" ? (
            <>
              <p className="mt-2 text-sm text-muted-foreground">{tabs.has("payroll") ? "Company totals. Pay by person is on Payroll and Pay items, to read only." : "Company totals only. Pay by person is for HR."}</p>
              <Totals d={d} full={false} />
            </>
          ) : null}
        </>
      )}
    </Shell>
  );
}
