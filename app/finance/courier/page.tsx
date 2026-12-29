import { Info } from "@/components/info";
import { AMBER, CLEAN, COURIERS, COURIER_FLAGS, FLAG_LABEL, H2, PROBLEM, RED } from "@/lib/constants";
import type { CourierQ, Flag, PendingItem, RunListItem } from "@/lib/types";
import Link from "next/link";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Disclosure } from "@/components/disclosure";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { FinanceNav } from "../_nav";
import { approveClearAction, clearPendingAction, importOldRunsAction, importOldStatementsAction, linkSecondCnAction, markUnpaidAction, removeStatementAction, setChargeRateAction, uploadStatementAction, recheckRunAction, removeRunAction, reopenAction, acceptRunAction, runCourierAction } from "@/lib/actions/courier";
import { getRun, listRuns, oldCourierPlan, pendingItems, readLinks } from "@/lib/live/courier-recon";
import { listStatements, oldStatementPlan } from "@/lib/live/courier-statements";
import { STATEMENT_COURIERS } from "@/lib/courier-statements";
import { getCourierMoney } from "@/lib/live/courier-money";
import { MARK_STATES } from "@/lib/courier-money";
import { CourierFileUpload } from "@/components/courier-file-upload";
import { runStatus } from "@/lib/finance/courier-recon";
import { holdsPower } from "@/lib/powers";
import { decidesFinance, requireModule } from "@/lib/access";
import { LinkTabs } from "@/components/link-tabs";
import { userMessage } from "@/lib/services/errors";

export const dynamic = "force-dynamic";

const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;
const tone = (f: string) => (RED.includes(f as Flag) ? "text-red-700" : AMBER.includes(f as Flag) ? "text-amber-700" : CLEAN.includes(f as Flag) ? "text-emerald-700" : "text-muted-foreground");

async function attempt<T>(fn: () => Promise<T>): Promise<{ data: T | null; error: string }> {
  try {
    return { data: await fn(), error: "" };
  } catch (e) {
    return { data: null, error: userMessage(e, "failed", 240) };
  }
}

export default async function CourierPage({ searchParams }: { searchParams: Promise<CourierQ> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const view = q.view === "pending" ? "pending" : q.view === "old" ? "old" : q.view === "statements" ? "statements" : q.view === "money" ? "money" : "runs";
  const [runs, pend, links] = await Promise.all([attempt(() => listRuns()), attempt(() => pendingItems()), view === "pending" ? readLinks() : Promise.resolve(null)]);
  const items = pend.data?.items || [];
  const perRun = runStatus(items);
  const pendingNow = items.filter((i) => i.status === "pending");

  return (
    <Shell title="Finance courier" email={email}>
      <FinanceNav active="courier" />
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text="Each courier file (CN, the courier's status, order no, date) is set against GTech's e-com challans and posted returns. Red: the courier returned it and GTech has no return, the courier delivered it and GTech posted a return, or the CN is not in GTech. Amber: in transit too long, cancelled with nothing posted, the same CN twice. Every run feeds one pending list, judged again against today's GTech on each visit, so a parcel GTech fixes later clears by itself. Matched counts only clean rows: a row is matched, red, amber or not checked, never two of these."
      />
      <LinkTabs
        label="Courier views"
        items={[
          { href: "/finance/courier", label: "Runs", current: view === "runs" },
          { href: "/finance/courier?view=pending", label: `Pending list (${pendingNow.length})`, current: view === "pending" },
          { href: "/finance/courier?view=money", label: "Courier money", current: view === "money" },
          { href: "/finance/courier?view=statements", label: "Payment statements", current: view === "statements" },
          { href: "/finance/courier?view=old", label: "From the old dashboard", current: view === "old" },
        ]}
      />
      {q.error ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{q.error}</AlertDescription></Alert> : null}
      {q.done ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">{q.done}</AlertDescription></Alert> : null}
      {runs.error ? <Card className="mt-4"><CardContent>The runs could not be read: {runs.error}{/404|42P01|PGRST|does not exist|Could not find/i.test(runs.error) ? " The courier tables are not set up in the database yet." : ""}</CardContent></Card> : null}
      {pend.error ? <Card className="mt-4"><CardContent>The pending list could not be built: {pend.error}</CardContent></Card> : null}
      {pend.data && !pend.data.live ? <Card className="mt-4"><CardContent>GTech could not be read ({pend.data.error}), so the pending list shows each file as it was judged when uploaded, not today. New runs need GTech.</CardContent></Card> : null}

      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Pending now</p><p className="mt-1 text-2xl font-semibold tabular-nums text-red-700">{pendingNow.length}</p><p className="mt-1 text-xs text-muted-foreground">{pkr(pendingNow.reduce((s, i) => s + (i.amount || 0), 0))}{pendingNow.some((i) => i.amount == null) ? ` · ${pendingNow.filter((i) => i.amount == null).length} with no value` : ""}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Resolved</p><p className="mt-1 text-2xl font-semibold tabular-nums">{items.filter((i) => i.status === "resolved").length}</p><p className="mt-1 text-xs text-muted-foreground">GTech fixed, a later file, or a written clear</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Clean</p><p className="mt-1 text-2xl font-semibold tabular-nums">{items.filter((i) => i.status === "clean").length}</p><p className="mt-1 text-xs text-muted-foreground">CNs never a problem</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Awaiting approval</p><p className="mt-1 text-2xl font-semibold tabular-nums">{pendingNow.filter((i) => i.awaiting).length}</p><p className="mt-1 text-xs text-muted-foreground">hand clears over Rs 10,000</p></CardContent></Card>
      </section>

      {view === "runs" ? <RunsView q={q} runs={runs.data || []} perRun={perRun} /> : view === "old" ? <OldView /> : view === "statements" ? <StatementsView /> : view === "money" ? <MoneyView q={q} /> : <PendingView q={q} items={items} email={email} links={links ? Object.entries(links.links) : []} />}
    </Shell>
  );
}

async function RunsView({ q, runs, perRun }: { q: CourierQ; runs: RunListItem[]; perRun: ReturnType<typeof runStatus> }) {
  const open = q.run ? await attempt(() => getRun(Number(q.run))) : null;
  const live = runs.filter((r) => !r.removed);
  const removed = runs.filter((r) => r.removed);
  return (
    <>
      {open?.data ? <RunDetail run={open.data} q={q} /> : open?.error ? <Card className="mt-4"><CardContent>Run #{q.run} could not be read: {open.error}</CardContent></Card> : null}

      <h2 className={H2}>Reconcile a courier file</h2>
      <CourierFileUpload action={runCourierAction} />
      <Disclosure summary="…or paste the rows (header row first)" className="mt-3" triggerClassName="py-0 font-normal text-muted-foreground" contentClassName="px-1 pt-2 pb-1">
        <form action={runCourierAction} className="grid gap-2">
          <div className="flex flex-wrap items-end gap-2">
            <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Courier
              <NativeSelect name="courier" defaultValue="M&P Courier">{COURIERS.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}</NativeSelect>
            </Label>
            <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Label<Input name="label" placeholder="M&P July to Oct 26" /></Label>
            <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">File name<Input name="file" placeholder="M&P July to Oct 26.xlsx" /></Label>
          </div>
          <Textarea name="csv" rows={6} className="field-sizing-fixed" placeholder={"CN,Status,Order No,Booking Date\n565258810000014,Delivered,MND-212736,28/07/2026"} />
          <p className="text-xs text-muted-foreground"><Info label="How this works">The CN (or order no) and status columns are needed; the booking date lets the page judge parcels in transit and the GTech-only list.</Info></p>
          <div><Button type="submit">Reconcile and save</Button></div>
        </form>
      </Disclosure>

      <h2 className={H2}>Runs · {live.length} kept</h2>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
        <Table>
          <TableHeader><TableRow><TableHead>#</TableHead><TableHead>When</TableHead><TableHead>Courier</TableHead><TableHead>Label · file</TableHead><TableHead className="text-right">Rows</TableHead><TableHead className="text-right">Matched</TableHead><TableHead className="text-right">Red</TableHead><TableHead className="text-right">Amber</TableHead><TableHead className="text-right">Not checked</TableHead><TableHead>By</TableHead><TableHead className="text-right">Pending now</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {!live.length ? <TableRow><TableCell colSpan={12} className="text-muted-foreground">No runs yet.</TableCell></TableRow> : live.map((r) => {
              const st = perRun.get(r.id);
              return (
                <TableRow key={r.id}>
                  <TableCell>#{r.id}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{String(r.at).slice(0, 16).replace("T", " ")}</TableCell>
                  <TableCell>{r.courier}</TableCell>
                  <TableCell className="max-w-64">{r.label}<div className="text-xs text-muted-foreground">{r.file_name}</div>{r.summary.proposed ? (
                    <form action={acceptRunAction} className="mt-1 flex flex-wrap items-center gap-2 text-xs text-amber-700">
                      <input type="hidden" name="id" value={r.id} />
                      Sent in by {r.by_name || r.by_email}. It counts nowhere until you accept it.
                      <Button type="submit" size="sm" variant="outline">Accept</Button>
                    </form>
                  ) : null}{r.rechecked_as ? <div className="text-xs text-amber-700">old result: re-checked as #{r.rechecked_as}</div> : null}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.summary.rows}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.summary.matched}</TableCell>
                  <TableCell className="text-right tabular-nums text-red-700">{r.summary.red}</TableCell>
                  <TableCell className="text-right tabular-nums text-amber-700">{r.summary.amber}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{r.summary.other}</TableCell>
                  <TableCell className="text-xs">{r.by_name || r.by_email}</TableCell>
                  <TableCell className="text-right text-xs">
                    {r.rechecked_as ? <span className="text-muted-foreground">see #{r.rechecked_as}</span> : st ? (
                      <>
                        <span className={st.pending ? "font-medium text-red-700" : ""}>{st.pending ? pkr(st.pending_amt) : "none"}</span>
                        <div className="text-muted-foreground">{st.pending} pending · {st.resolved} resolved · {st.clean} clean{st.current < r.summary.rows ? ` · ${r.summary.rows - st.current} rows now spoken for by a later file or repeated` : ""}</div>
                      </>
                    ) : <span className="text-muted-foreground">every CN is on a later file</span>}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Link className="text-sm underline" href={`/finance/courier?run=${r.id}`}>open</Link>
                      <a className="text-sm underline" href={`/finance/courier/export?run=${r.id}`}>CSV</a>
                      <form action={recheckRunAction}><input type="hidden" name="id" value={r.id} /><Button type="submit" size="sm" variant="outline">re-check</Button></form>
                    </div>
                    <form action={removeRunAction} className="mt-1 flex gap-1"><input type="hidden" name="id" value={r.id} /><Input name="reason" placeholder="why remove" className="h-7 w-28 text-xs" /><Button type="submit" size="sm" variant="outline">remove</Button></form>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </CardContent>
      </Card>
      <p className="mt-1 text-xs text-muted-foreground"><Info label="How this works">Matched + red + amber + not checked = rows. Pending now counts each CN once, by today&apos;s state, on the latest file that mentions it; the value is the GTech challan&apos;s net sales.</Info></p>
      {removed.length ? <p className="mt-2 text-xs text-muted-foreground">Removed runs (kept on file; their problems stay on the pending list): {removed.map((r) => `#${r.id} ${r.label} - ${r.removed?.by || ""}: "${r.removed?.reason || ""}"`).join(" · ")}</p> : null}
    </>
  );
}

function RunDetail({ run, q }: { run: NonNullable<Awaited<ReturnType<typeof getRun>>>; q: CourierQ }) {
  const flag = COURIER_FLAGS.includes(q.flag as Flag) ? (q.flag as Flag) : "";
  const lines = run.result.lines.filter((l) => !flag || l.flag === flag);
  const pg = slicePage(lines, readPage(q.page), 50);
  const c = run.summary.counts;
  return (
    <>
      <h2 className={H2}>Run #{run.id} · {run.courier} · {run.label}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{run.summary.rows} rows · {run.summary.found} found in GTech · window {run.summary.window.from} to {run.summary.window.to} · by {run.by_name || run.by_email} {String(run.at).slice(0, 16).replace("T", " ")}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <Link href={`/finance/courier?run=${run.id}`} className={buttonVariants({ variant: !flag ? "secondary" : "ghost", size: "xs" })}>all {run.summary.rows}</Link>
        {COURIER_FLAGS.filter((f) => c[f]).map((f) => <Link key={f} href={`/finance/courier?run=${run.id}&flag=${f}`} className={cn(buttonVariants({ variant: flag === f ? "secondary" : "ghost", size: "xs" }), tone(f))}>{FLAG_LABEL[f]}: {c[f]}</Link>)}
        {c.not_in_courier_file ? <span className="text-muted-foreground">In GTech for these dates, not in this file: {c.not_in_courier_file} (information: a statement lists what it settled)</span> : null}
        {c.courier_blank ? <span className="text-muted-foreground">Dispatched in GTech with no courier name: {c.courier_blank}</span> : null}
      </div>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead>#</TableHead><TableHead>CN</TableHead><TableHead>Order</TableHead><TableHead>Courier status</TableHead><TableHead>Date</TableHead><TableHead>Flag</TableHead><TableHead>GTech challan</TableHead><TableHead>Return</TableHead></TableRow></TableHeader>
            <TableBody>
              {pg.rows.map((l) => (
                <TableRow key={l.i}>
                  <TableCell>{l.i}</TableCell><TableCell>{l.cn}</TableCell><TableCell>{l.order}</TableCell><TableCell>{l.status}</TableCell><TableCell>{l.date}</TableCell>
                  <TableCell className={`text-xs ${tone(l.flag)}`}>{FLAG_LABEL[l.flag] || l.flag}{l.courier_mismatch ? <div className="text-amber-700">GTech has another courier: {l.gtech_courier}</div> : null}</TableCell>
                  <TableCell className="text-xs">{l.dc}{l.gtech_date ? ` · ${l.gtech_date}` : ""}{l.how && l.how !== "cn" ? <div className="text-muted-foreground">by {l.how}</div> : null}</TableCell>
                  <TableCell className="text-xs">{l.ret_dc}{l.ret_date ? ` · ${l.ret_date}` : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...pg} href={(n) => pageHref("/finance/courier", { run: String(run.id), flag }, n)} />
    </>
  );
}

function PendingView({ q, items, email, links }: { q: CourierQ; items: PendingItem[]; email: string; links: [string, { cn2: string; note: string; by_name: string; at: string }][] }) {
  const linking = String(q.link || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 40);
  const status = q.status === "resolved" ? "resolved" : "pending";
  const problem = PROBLEM.has(q.problem as Flag) ? (q.problem as Flag) : "";
  const couriers = [...new Set(items.map((i) => i.courier))].sort();
  const courier = couriers.includes(q.courier || "") ? q.courier! : "";
  // find one parcel by its CN or order number (any part of it; spaces, # and - are ignored)
  const find = String(q.find || "").replace(/[\s#-]/g, "").toLowerCase().slice(0, 40);
  const has = (v: string) => v.replace(/[\s#-]/g, "").toLowerCase().includes(find);
  const shown = items.filter((i) => i.status === status && (!problem || i.now === problem || i.problem === problem) && (!courier || i.courier === courier) && (!find || has(i.cn) || has(i.order))).sort((a, b) => (b.amount || 0) - (a.amount || 0));
  const pg = slicePage(shown, readPage(q.page), 100);
  const approver = holdsPower(email, "finance_head");
  const mayClear = decidesFinance(email);
  const awaiting = items.filter((i) => i.awaiting);
  return (
    <>
      <form method="get" action="/finance/courier" className="mt-6 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="pending" />
        <NativeSelect name="status" defaultValue={status}><NativeSelectOption value="pending">Pending</NativeSelectOption><NativeSelectOption value="resolved">Resolved</NativeSelectOption></NativeSelect>
        <NativeSelect name="problem" defaultValue={problem}><NativeSelectOption value="">Every problem</NativeSelectOption>{[...PROBLEM].map((p) => <NativeSelectOption key={p} value={p}>{FLAG_LABEL[p]}</NativeSelectOption>)}</NativeSelect>
        <NativeSelect name="courier" defaultValue={courier}><NativeSelectOption value="">Every courier</NativeSelectOption>{couriers.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}</NativeSelect>
        <Input name="find" defaultValue={q.find || ""} placeholder="CN or order no" className="w-44" />
        <Button type="submit" size="sm">Filter</Button>
        <a className="px-2 py-2 text-sm underline" href={`/finance/courier/export?view=pending&status=${status}`}>CSV</a>
        <span className="ml-auto text-xs text-muted-foreground">{shown.length} items · {pkr(shown.reduce((s, i) => s + (i.amount || 0), 0))}</span>
      </form>

      {linking ? (
        <form id="link" action={linkSecondCnAction} className="mt-4">
          <Card>
            <CardContent className="grid gap-2">
              <p className="font-medium">The courier lists {linking}, but GTech has no parcel under that CN.</p>
              <p className="text-xs">If GTech holds this parcel under another CN (a re-shipment, a return pickup, an exchange), type that CN. Courier files that list {linking} are then matched to it.</p>
              <input type="hidden" name="second" value={linking} />
              <div className="flex flex-wrap gap-2"><Input name="first" placeholder="CN GTech holds" className="w-56" /><Input name="note" placeholder="note (optional)" className="w-64" /><Button type="submit" size="sm">Link</Button></div>
            </CardContent>
          </Card>
        </form>
      ) : null}
      {links.length ? (
        <Disclosure summary={<>{links.length} second-CN link{links.length === 1 ? "" : "s"} saved</>} className="mt-3" triggerClassName="py-0 font-normal" contentClassName="px-1 pt-2 pb-1">
          <ul className="grid gap-1 text-xs">
            {links.map(([first, l]) => (
              <li key={first} className="flex flex-wrap items-center gap-2">
                <span>{first} → courier calls it {l.cn2}{l.note ? ` · ${l.note}` : ""} · {l.by_name}, {l.at.slice(0, 10)}</span>
                <form action={linkSecondCnAction}><input type="hidden" name="first" value={first} /><input type="hidden" name="remove" value="yes" /><Button type="submit" size="sm" variant="outline">Remove</Button></form>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}

      {approver && awaiting.length ? (
        <form action={approveClearAction} className="mt-4">
          <Card>
            <CardContent className="grid gap-2">
              <p className="font-medium">{awaiting.length} hand clears wait for your approval</p>
              {awaiting.map((i) => <Label key={i.key} className="items-start leading-normal font-normal text-xs select-text"><Checkbox name="key" value={i.key} defaultChecked /> {i.cn || i.order} · {i.courier} · {i.amount == null ? "no value" : pkr(i.amount)} · {i.how}</Label>)}
              <div className="flex flex-wrap gap-2"><Input name="note" placeholder="note (needed to send back)" className="w-80" /><Button type="submit" size="sm" name="approve" value="yes">Approve</Button><Button type="submit" size="sm" variant="outline" name="approve" value="no">Send back</Button></div>
            </CardContent>
          </Card>
        </form>
      ) : null}

      <form action={clearPendingAction}>
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead />{["CN", "Order", "Courier", "Problem", "File", "Date"].map((h) => <TableHead key={h}>{h}</TableHead>)}<TableHead className="text-right">Value</TableHead><TableHead>How</TableHead></TableRow></TableHeader>
            <TableBody>
              {!pg.total ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">Nothing here.</TableCell></TableRow> : pg.rows.map((i) => (
                <TableRow key={i.key}>
                  <TableCell>{mayClear && status === "pending" && !i.awaiting ? <Checkbox name="key" value={i.key} aria-label={`clear ${i.key}`} /> : null}</TableCell>
                  <TableCell>{i.cn}</TableCell><TableCell>{i.order}</TableCell><TableCell>{i.courier}</TableCell>
                  <TableCell className={`text-xs ${status === "pending" ? "text-red-700" : ""}`}>{i.problem ? FLAG_LABEL[i.problem] : ""}</TableCell>
                  <TableCell className="text-xs"><Link className="underline" href={`/finance/courier?run=${i.run}`}>#{i.run}</Link> {i.run_label}</TableCell>
                  <TableCell>{i.date}</TableCell>
                  <TableCell className="text-right tabular-nums">{i.amount == null ? "" : pkr(i.amount)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {i.how}
                    {status === "pending" && i.now === "not_in_gtech" && i.cn ? (
                      <span className="mt-1 block"><Link className="underline" href={`/finance/courier?view=pending&link=${encodeURIComponent(i.cn)}#link`}>Known in GTech under another CN?</Link></span>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </CardContent>
        </Card>
        {mayClear && status === "pending" ? (
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <Input name="reason" placeholder="why these are cleared (kept and shown)" className="w-96" />
            <Button type="submit" size="sm">Clear ticked items</Button>
          </div>
        ) : null}
      </form>
      {mayClear && status === "resolved" ? (
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {pg.rows.filter((i) => i.cleared).map((i) => <form key={i.key} action={reopenAction} className="flex gap-1"><input type="hidden" name="key" value={i.key} /><Input name="reason" placeholder="why re-open" className="h-7 w-32 text-xs" /><Button type="submit" size="sm" variant="outline">re-open {i.cn || i.order}</Button></form>)}
        </div>
      ) : null}
      <Pager {...pg} href={(n) => pageHref("/finance/courier", { view: "pending", status, problem, courier, find }, n)} />
    </>
  );
}

async function MoneyView({ q }: { q: CourierQ }) {
  const got = await attempt(() => getCourierMoney());
  if (got.error || !got.data) return <Card className="mt-4"><CardContent>Courier money could not be built: {got.error}</CardContent></Card>;
  const { result: r } = got.data;
  const courier = r.couriers.some((c) => c.courier === q.courier) ? String(q.courier) : "";
  const unpaid = r.unpaid.filter((u) => (!courier || u.courier === courier) && (q.mark === "marked" ? !!u.mark : q.mark === "all" ? true : !u.mark || u.mark === "claimed"));
  const pg = slicePage(unpaid, readPage(q.page), 100);
  const money = r.couriers.filter((c) => c.courier !== "Other" && c.courier !== "No courier");
  const issues: [string, string, typeof r.paid_twice][] = [
    ["Paid twice", "The same parcel is on two statements.", r.paid_twice],
    ["Paid a different amount", "The courier's COD on the statement is not the order value.", r.amount_mismatch],
    ["Paid for a parcel that came back", "The courier's file says returned, and a statement paid cash for it.", r.paid_for_returned],
    ["Delivered, but GTech holds a return", "A customer return after delivery, or a return keyed on the wrong parcel.", r.returned_after_delivery],
    ["On a statement, not in GTech", "A statement line GTech has no parcel of that courier for.", r.not_in_gtech],
  ];
  return (
    <>
      <ReadMore className="mt-4 text-sm text-muted-foreground" lines={2} text="What the couriers with no payment feed (BlueEx, M&P, Dex and the rest) still owe. Every delivered cash-on-delivery parcel GTech dispatched is set against the payment statements saved on the Payment statements tab. A parcel is delivered when a statement paid it, the courier's own file says so, or Shopify shows it delivered or paid. It is owed once it is over 14 days from dispatch with no statement. PostEx money comes from PostEx itself, on the E-com Ops couriers page. Nothing here changes GTech, Shopify or the bank." />
      {!r.shopify_known ? <Card className="mt-4"><CardContent>Shopify could not be read, so every delivered parcel is counted as cash on delivery and the owed figures are too high. They correct themselves at the next refresh.</CardContent></Card> : null}
      {!r.statements ? <Card className="mt-4"><CardContent>No payment statement is saved yet, so every delivered parcel shows as owed. Save the courier&apos;s statements first (Payment statements, or bring the old dashboard&apos;s across).</CardContent></Card> : null}
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
        <Table>
          <TableHeader><TableRow><TableHead>Courier</TableHead><TableHead className="text-right">Dispatched</TableHead><TableHead className="text-right">Delivered</TableHead><TableHead className="text-right">COD delivered</TableHead><TableHead className="text-right">On statements</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="text-right">Owed</TableHead><TableHead className="text-right">Owed, net of charges</TableHead><TableHead className="text-right">Marked</TableHead><TableHead className="text-right">Returned</TableHead><TableHead className="text-right">Missing</TableHead></TableRow></TableHeader>
          <TableBody>
            {money.map((c) => (
              <TableRow key={c.courier}>
                <TableCell><Link className="underline" href={`/finance/courier?view=money&courier=${encodeURIComponent(c.courier)}`}>{c.courier}</Link><div className="text-xs text-muted-foreground">{c.paid_known ? `statements ${c.stmt_from} to ${c.stmt_to}` : "no statement saved"}</div></TableCell>
                <TableCell className="text-right tabular-nums">{c.dispatched.toLocaleString("en-PK")}</TableCell>
                <TableCell className="text-right tabular-nums">{c.delivered.toLocaleString("en-PK")}</TableCell>
                <TableCell className="text-right tabular-nums">{pkr(c.cod_delivered)}</TableCell>
                <TableCell className="text-right tabular-nums">{c.stmt_parcels.toLocaleString("en-PK")}</TableCell>
                <TableCell className="text-right tabular-nums">{pkr(c.stmt_paid)}<div className="text-xs text-muted-foreground">charges {pkr(c.stmt_charges)}</div></TableCell>
                <TableCell className="text-right tabular-nums font-medium">{pkr(c.unpaid_cod)}<div className="text-xs text-muted-foreground">{c.unpaid_parcels.toLocaleString("en-PK")} parcels</div></TableCell>
                <TableCell className="text-right tabular-nums">{c.charge_per_parcel ? pkr(c.owed_est) : <span className="text-xs text-muted-foreground">set a rate</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{c.marked_cod ? pkr(c.marked_cod) : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{c.returned.toLocaleString("en-PK")}{c.return_rate != null ? <div className="text-xs text-muted-foreground">{c.return_rate}%</div> : null}</TableCell>
                <TableCell className="text-right tabular-nums">{c.missing}{c.missing_value ? <div className="text-xs text-muted-foreground">{pkr(c.missing_value)}</div> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </CardContent>
      </Card>
      <form action={setChargeRateAction} className="mt-3 flex flex-wrap items-end gap-2">
        <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Charge per parcel
          <NativeSelect name="courier" defaultValue={courier || money[0]?.courier}>{money.map((c) => <NativeSelectOption key={c.courier} value={c.courier}>{c.courier}</NativeSelectOption>)}</NativeSelect>
        </Label>
        <Input name="rate" placeholder="Rs" className="w-24" />
        <Button type="submit" size="sm" variant="outline">Save the rate</Button>
        <span className="text-xs text-muted-foreground">Used only for the &ldquo;net of charges&rdquo; column.</span>
      </form>

      <h2 className={H2}>Parcels the courier still owes · {unpaid.length}</h2>
      <form method="get" action="/finance/courier" className="mt-2 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="money" />
        <NativeSelect name="courier" defaultValue={courier}><NativeSelectOption value="">Every courier</NativeSelectOption>{money.map((c) => <NativeSelectOption key={c.courier} value={c.courier}>{c.courier}</NativeSelectOption>)}</NativeSelect>
        <NativeSelect name="mark" defaultValue={q.mark || ""}><NativeSelectOption value="">Owed and claimed</NativeSelectOption><NativeSelectOption value="marked">Marked written off or paid elsewhere</NativeSelectOption><NativeSelectOption value="all">All</NativeSelectOption></NativeSelect>
        <Button type="submit" size="sm">Filter</Button>
        <a className="px-2 py-2 text-sm underline" href={`/finance/courier/export?view=money${courier ? `&courier=${encodeURIComponent(courier)}` : ""}`}>CSV</a>
        <span className="ml-auto text-xs text-muted-foreground">{pkr(unpaid.reduce((s, u) => s + u.value, 0))}</span>
      </form>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
        <Table>
          <TableHeader><TableRow>{["Courier", "Order", "CN", "Sent", "Days"].map((h) => <TableHead key={h}>{h}</TableHead>)}<TableHead className="text-right">Value</TableHead><TableHead>Mark</TableHead></TableRow></TableHeader>
          <TableBody>
            {!pg.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">Nothing here.</TableCell></TableRow> : pg.rows.map((u) => (
              <TableRow key={u.key}>
                <TableCell>{u.courier}</TableCell><TableCell>{u.order}</TableCell><TableCell>{u.cn}</TableCell><TableCell>{u.sent}</TableCell><TableCell>{u.days}</TableCell>
                <TableCell className="text-right tabular-nums">{pkr(u.value)}</TableCell>
                <TableCell>
                  <form action={markUnpaidAction} className="flex flex-wrap items-center gap-1">
                    <input type="hidden" name="key" value={u.key} />
                    <NativeSelect name="state" defaultValue={u.mark || "claimed"} size="sm" className="[&>select]:text-xs">
                      {Object.entries(MARK_STATES).map(([k, label]) => <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>)}
                      <NativeSelectOption value="none">No mark</NativeSelectOption>
                    </NativeSelect>
                    <Input name="note" defaultValue={u.note} placeholder="note" className="h-7 w-36 text-xs" />
                    <Button type="submit" size="sm" variant="outline">Save</Button>
                  </form>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </CardContent>
      </Card>
      <Pager {...pg} href={(n) => pageHref("/finance/courier", { view: "money", courier, mark: q.mark || "" }, n)} />

      {issues.map(([title, help, list]) => (
        <Disclosure key={title} summary={<>{title} · {list.length}</>} className="mt-4" triggerClassName="py-0" contentClassName="pb-0">
          <p className="mt-1 text-xs text-muted-foreground">{help}</p>
          {list.length ? (
            <Card className="mt-2 mx-px py-0">
              <CardContent className="px-0">
                <Table>
                  <TableHeader><TableRow>{["Courier", "Order", "CN", "Sent"].map((h) => <TableHead key={h}>{h}</TableHead>)}<TableHead className="text-right">GTech value</TableHead><TableHead className="text-right">Courier / paid</TableHead><TableHead>Statement</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {list.slice(0, 100).map((x, i) => (
                      <TableRow key={`${x.cn}${x.order}${i}`}><TableCell>{x.courier}</TableCell><TableCell>{x.order}</TableCell><TableCell>{x.cn}</TableCell><TableCell>{x.sent}</TableCell><TableCell className="text-right tabular-nums">{pkr(x.value)}</TableCell><TableCell className="text-right tabular-nums">{x.courier_cod != null ? pkr(x.courier_cod) : x.paid != null ? pkr(x.paid) : ""}</TableCell><TableCell className="text-xs">{x.stmt}{x.ret_dc ? ` · return ${x.ret_dc}` : ""}</TableCell></TableRow>
                    ))}
                  </TableBody>
                </Table>
                {list.length > 100 ? <p className="p-2 text-xs text-muted-foreground">The latest 100 of {list.length}.</p> : null}
              </CardContent>
            </Card>
          ) : null}
        </Disclosure>
      ))}
    </>
  );
}

async function StatementsView() {
  const list = await attempt(() => listStatements());
  const rows = list.data || [];
  const kept = rows.filter((r) => !r.removed);
  return (
    <>
      <h2 className={H2}>Save a courier payment statement</h2>
      <p className="mt-1 text-xs text-muted-foreground"><Info label="How this works">A line the courier paid cash for was delivered; a parcel on the return sheet came back. The pending list uses both as evidence: an in-transit parcel that a statement paid or returned is settled, a parcel the courier returned that a statement paid is settled as delivered, and a parcel GTech has a return for that a statement lists as returned is settled as returned. Nothing here changes GTech or the bank.</Info></p>
      <form action={uploadStatementAction} className="mt-2 grid gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Courier
            <NativeSelect name="courier" defaultValue="BlueEx">{STATEMENT_COURIERS.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}</NativeSelect>
          </Label>
          <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Statement no<Input name="ref" placeholder="510280" /></Label>
          <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Label<Input name="label" placeholder="BlueEx 16/10 to 30/11/2025" /></Label>
          <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">File name<Input name="file" placeholder="510280.xlsx" /></Label>
        </div>
        <Textarea name="csv" rows={6} className="field-sizing-fixed" placeholder={"CN,Order No,COD,Charges,Tax,Net,Delivery Date\n5037291378,MND-198213,7980,300,50,7630,01/12/2025"} />
        <Textarea name="returns" rows={2} className="field-sizing-fixed" placeholder="Returned parcels on this statement (CNs, one per line or separated by commas) - optional" />
        <div><Button type="submit">Save the statement</Button></div>
      </form>
      <h2 className={H2}>Statements · {kept.length} kept</h2>
      {list.error ? <Card className="mt-4"><CardContent>The statements could not be read: {list.error}. Has scripts/sql/courier-statements.sql been run?</CardContent></Card> : null}
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
        <Table>
          <TableHeader><TableRow><TableHead>#</TableHead><TableHead>Saved</TableHead><TableHead>Courier</TableHead><TableHead>Label · file</TableHead><TableHead className="text-right">Lines</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="text-right">Returned</TableHead><TableHead>Dates</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {!rows.length ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">No statements yet.</TableCell></TableRow> : rows.map((r) => (
              <TableRow key={r.id} className={r.removed ? "opacity-60" : ""}>
                <TableCell>#{r.id}</TableCell>
                <TableCell className="whitespace-nowrap text-xs">{String(r.at).slice(0, 10)}<div className="text-muted-foreground">{r.by_name}</div></TableCell>
                <TableCell>{r.courier}</TableCell>
                <TableCell className="max-w-72">{r.label}<div className="text-xs text-muted-foreground">{r.file_name}{r.ref ? ` · ${r.ref}` : ""}</div></TableCell>
                <TableCell className="text-right tabular-nums">{r.summary.rows ?? 0}</TableCell>
                <TableCell className="text-right tabular-nums">{pkr(r.summary.paid ?? 0)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.summary.returns ?? 0}</TableCell>
                <TableCell className="whitespace-nowrap text-xs">{r.summary.from ? `${r.summary.from} to ${r.summary.to}` : ""}</TableCell>
                <TableCell>
                  {r.removed ? <span className="text-xs text-muted-foreground">removed: {r.removed.reason}</span> : (
                    <form action={removeStatementAction} className="flex gap-1"><input type="hidden" name="id" value={r.id} /><Input name="reason" placeholder="why remove" className="h-7 w-32 text-xs" /><Button type="submit" size="sm" variant="outline">Remove</Button></form>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </CardContent>
      </Card>
    </>
  );
}

async function OldStatementsPlan() {
  const plan = await attempt(() => oldStatementPlan());
  if (plan.error) return <Card className="mt-4"><CardContent>The old dashboard&apos;s statements could not be read: {plan.error}</CardContent></Card>;
  const list = plan.data || [];
  const fresh = list.filter((r) => r.state === "new");
  return (
    <>
      <h2 className={H2}>Courier payment statements saved in the old dashboard · {list.length}</h2>
      <form action={importOldStatementsAction}>
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead /><TableHead>#</TableHead><TableHead>When</TableHead><TableHead>Courier</TableHead><TableHead>Label</TableHead><TableHead className="text-right">Lines</TableHead><TableHead className="text-right">Paid</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {!list.length ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">The old dashboard has no statements.</TableCell></TableRow> : list.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{r.state === "new" ? <Checkbox name="id" value={String(r.id)} defaultChecked aria-label={`bring statement ${r.id}`} /> : null}</TableCell>
                  <TableCell>#{r.id}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{r.at.slice(0, 10)}</TableCell>
                  <TableCell>{r.courier}</TableCell>
                  <TableCell className="max-w-72">{r.label}{r.removed ? <span className="text-xs text-muted-foreground"> · removed there</span> : null}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.rows}</TableCell>
                  <TableCell className="text-right tabular-nums">{pkr(r.paid)}</TableCell>
                  <TableCell className="text-xs">{r.state === "here" ? <span className="text-emerald-700">already here</span> : "not here yet"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </CardContent>
        </Card>
        {fresh.length ? <div className="mt-3"><Button type="submit">Bring {fresh.length} statement{fresh.length === 1 ? "" : "s"} across</Button></div> : <p className="mt-3 text-sm text-muted-foreground">Every statement of the old dashboard is already here.</p>}
      </form>
    </>
  );
}

async function OldView() {
  const plan = await attempt(() => oldCourierPlan());
  if (plan.error) return <Card className="mt-4"><CardContent>The old dashboard could not be read: {plan.error}</CardContent></Card>;
  const runs = plan.data || [];
  const fresh = runs.filter((r) => r.state === "new");
  return (
    <>
      <h2 className={H2}>Courier runs saved in the old dashboard · {runs.length}{" "}<Info>Runs Shoaib saved on dashboard.mendeez.com. A run not here yet can be brought across with its own number; its lines are kept as the old page judged them, and its counts are worked out again so matched, red, amber and not checked never overlap. Nothing is saved until you press the button.</Info></h2>
      <form action={importOldRunsAction}>
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead /><TableHead>#</TableHead><TableHead>When</TableHead><TableHead>Courier</TableHead><TableHead>Label · file</TableHead><TableHead className="text-right">Rows</TableHead><TableHead>Here</TableHead></TableRow></TableHeader>
            <TableBody>
              {!runs.length ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">The old dashboard has no courier runs.</TableCell></TableRow> : runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{r.state === "new" ? <Checkbox name="id" value={String(r.id)} defaultChecked aria-label={`bring run ${r.id}`} /> : null}</TableCell>
                  <TableCell>#{r.id}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{r.at.slice(0, 16).replace("T", " ")}</TableCell>
                  <TableCell>{r.courier}</TableCell>
                  <TableCell className="max-w-72">{r.label}<div className="text-xs text-muted-foreground">{r.file_name}{r.recheck_of ? ` · re-check of #${r.recheck_of}` : ""}{r.removed ? " · removed there" : ""}</div></TableCell>
                  <TableCell className="text-right tabular-nums">{r.rows}</TableCell>
                  <TableCell className="text-xs">{r.state === "here" ? <span className="text-emerald-700">already here</span> : r.state === "conflict" ? <span className="text-amber-700">this number holds a different run here: left alone</span> : "not yet"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </CardContent>
        </Card>
        {fresh.length ? <div className="mt-3"><Button type="submit">Bring {fresh.length} run{fresh.length === 1 ? "" : "s"} across</Button></div> : <p className="mt-3 text-sm text-muted-foreground">Every run of the old dashboard is already here.</p>}
      </form>
      <OldStatementsPlan />
    </>
  );
}
