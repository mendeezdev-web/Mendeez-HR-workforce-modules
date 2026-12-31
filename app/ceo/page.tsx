import { BRIEF_FLAGS, MORNING_KEY } from "@/lib/constants";
import type { BriefEntry } from "@/lib/types";
import Link from "next/link";
import { Suspense } from "react";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ask } from "@/lib/actions/ceo";
import { writeMorningBrief } from "@/lib/actions/ceo-brief";
import { readAppConfig } from "@/lib/live/app-config";
import { ADMIN_EXPENSE_HEADS, ADMIN_EXPENSE_MESSAGES } from "@/lib/constants";
import { approveAllExpensesAction, decideExpenseAction } from "@/lib/actions/admin-expenses";
import { approvesExpenses, waitingEntries } from "@/lib/services/admin-expenses";
import { approvesPettySheets, listPettySheets } from "@/lib/services/petty-sheets";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableRow, TableCell } from "@/components/ui/table";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { ceoConfigured, ceoGoal, ceoNotes, ceoSnapshot } from "@/lib/live/ceo";
import { ExpenseReceipt } from "@/components/expense-receipt";
import { LedgerWarning } from "@/components/ledger-warning";
import { ProfitAdjustment } from "@/components/profit-adjustment";
import { glConfigured } from "@/lib/api/gl";
import { BuyAsks } from "./_buy-asks";
import { TargetBanner } from "./_target-banner";
import { CeoTabs } from "./_tabs";
import { FeedStrip } from "@/components/feed-strip";
import { requireModule } from "@/lib/access";
import { CashAlerts } from "@/components/cash-alerts";
import { getEscalations } from "@/lib/live/escalations";
import { logSummary } from "@/lib/live/special-discount";
import { getSpecialDiscountCheck } from "@/lib/live/special-discount-check";
import { problemRows } from "@/lib/special-discount-check";
import { dbConfigured } from "@/lib/api/gtech";
import { pktToday } from "@/lib/services/dates";
import { buildPl } from "@/lib/finance-pl";
import { plCaveat } from "@/lib/finance/pl-caveat";
import { readAuditedMonths } from "@/lib/live/finance-audited";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

function pktTime(iso: string) {
  return new Date(Date.parse(iso) + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ") + " PKT";
}

export default async function CeoPage({ searchParams }: { searchParams: Promise<{ e?: string; page?: string; note?: string; brief?: string; ok?: string; adj?: string; buy?: string }> }) {
  const email = await requireModule("ceo");
  const q = await searchParams;
  let error = "";
  let snap = null as Awaited<ReturnType<typeof ceoSnapshot>> | null;
  if (!glConfigured()) error = "Add GTECH_API_KEY to mendeez-live/.env.local, then restart.";
  else {
    try {
      snap = await ceoSnapshot();
    } catch (e) {
      error = e instanceof Error && e.message === "missing-gl-key" ? "The ledger key is not set." : "The ledger API did not answer.";
    }
  }
  const goal = await ceoGoal().catch(() => null);
  const escalations = await getEscalations().catch(() => null);
  // Admin expenses the team sent for approval (Admin > Expenses): decided here or on the sheet
  const expenses = approvesExpenses(email) ? await waitingEntries().catch(() => null) : null;
  const expenseMsg = ADMIN_EXPENSE_MESSAGES[q.ok || q.e || ""];
  // Petty cash sheets uploaded on Admin > Petty Cash: opened and decided on their own page
  const pettySheets = approvesPettySheets(email) ? await listPettySheets().then((l) => l.filter((s) => s.status === "waiting")).catch(() => []) : [];
  const notes = slicePage(await ceoNotes(), readPage(q.note));
  const banks = slicePage(snap?.banks || [], readPage(q.page));
  const specials = await logSummary(pktToday().slice(0, 7));
  // The ledger posts most cost of sales when the month is closed, so this month's net is far too high until then.
  const caveat = snap?.gl
    ? plCaveat({ month: snap.gl.from.slice(6, 10) + "-" + snap.gl.from.slice(0, 2), isCurrent: true, pl: buildPl(snap.gl.pl, snap.typed?.adjustment ?? null), audited: await readAuditedMonths().catch(() => []) })
    : null;
  let brief: BriefEntry | null = null;
  try {
    brief = (await readAppConfig<{ latest: BriefEntry | null }>(MORNING_KEY, { fresh: true }))?.latest ?? null;
  } catch {
    brief = null;
  }

  return (
    <Shell title="CEO" email={email}>
      <CeoTabs current="/ceo" />
      <ReadMore
        text="Private. The goal is Rs 1 crore net a month, measured on the audited accounts of a closed month. The ledger is before month-end close. Shop sales include GST and leave GiftKarte out. A pasted bank line is a movement in the uploaded file, not the balance at the bank."
        lines={3}
        className="text-sm text-muted-foreground"
      />
      <p className="mt-3 text-sm">
        <Link href="/ceo/targets" className="underline">Sales targets: approve next month</Link>
      </p>
      <Suspense fallback={null}>
        <FeedStrip quiet />
      </Suspense>
      <Suspense fallback={null}>
        <TargetBanner />
      </Suspense>
      {q.e === "key" ? <Card className="mt-4"><CardContent><ReadMore text="Add GEMINI_API_KEY to mendeez-live/.env.local, then restart. The numbers above stay. The strategist does not answer without that key." lines={2} /></CardContent></Card> : null}
      {q.e === "1" ? <Card className="mt-4"><CardContent><p>The strategist did not answer. The ledger above is unchanged.</p></CardContent></Card> : null}
      {error ? <Card className="mt-4"><CardContent><p>{error}</p></CardContent></Card> : null}
      {expenseMsg && (q.ok || q.e) && expenseMsg[1] ? <Card size="sm" className="mt-4"><CardContent><p>{expenseMsg[1]}</p></CardContent></Card> : null}
      {pettySheets.length ? (
        <Card size="sm" className="mt-4">
          <CardContent>
            {pettySheets.length} petty cash {pettySheets.length === 1 ? "sheet is" : "sheets are"} waiting for your approval (Rs {Math.round(pettySheets.reduce((a, s) => a + s.total, 0)).toLocaleString("en-PK")}).{" "}
            <Link href="/admin-desk/petty-cash" className="underline">Open petty cash sheets</Link>
          </CardContent>
        </Card>
      ) : null}
      {approvesExpenses(email) && !expenses ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">The admin expense sheets could not be read, so what waits for you there is not shown. Reload in a minute.</AlertDescription></Alert> : null}
      {expenses?.length ? (
        <section className="mt-6">
          <Card>
          <CardContent>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-medium">Admin expenses for your approval ({expenses.length}, Rs {money(expenses.reduce((s, e) => s + e.amount, 0)).replace(/^Rs\s*/, "")})</h2>
            <Link href="/admin-desk/expenses" className="text-xs underline">Open the sheet</Link>
          </div>
          <ul className="mt-3 grid gap-3">
            {expenses.slice(0, 15).map((e) => (
              <li key={e.id} className="text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span>
                    {e.title}
                    <span className="block text-xs text-muted-foreground">{e.date} · {ADMIN_EXPENSE_HEADS.find((h) => h.key === e.head)?.label} · by {e.by_name}</span>
                    <ExpenseReceipt entry={e} />
                  </span>
                  <span className="font-medium tabular-nums">{money(e.amount)}</span>
                </div>
                <form action={decideExpenseAction} className="mt-2 flex flex-wrap items-center gap-1.5">
                  <input type="hidden" name="return" value="ceo" />
                  <input type="hidden" name="month" value={e.date.slice(0, 7)} />
                  <input type="hidden" name="id" value={e.id} />
                  <Input name="note" maxLength={200} placeholder="Note (needed to reject)" className="h-8 w-48" />
                  <Button type="submit" size="sm" name="decision" value="approved">Approve</Button>
                  <Button type="submit" size="sm" variant="outline" name="decision" value="rejected">Reject</Button>
                </form>
              </li>
            ))}
          </ul>
          {expenses.length > 15 ? <p className="mt-2 text-xs text-muted-foreground">{expenses.length - 15} more on the sheet.</p> : null}
          {[...new Set(expenses.map((e) => e.date.slice(0, 7)))].map((m) => (
            <form key={m} action={approveAllExpensesAction} className="mt-3">
              <input type="hidden" name="return" value="ceo" />
              <input type="hidden" name="month" value={m} />
              <Button type="submit" size="sm" variant="outline">Approve all of {m}</Button>
            </form>
          ))}
          </CardContent>
          </Card>
        </section>
      ) : null}
      <Suspense fallback={null}>
        <BuyAsks email={email} flag={q.buy} />
      </Suspense>
      {specials ? (
        <Card className="mt-4 py-0">
          <CardContent className="px-4 py-3">
            <Link href="/outlets/special-discount" className="font-medium underline underline-offset-4">Special 25% discount</Link>
            {specials.count
              ? `: ${specials.count} use${specials.count === 1 ? "" : "s"} this month, Rs ${pkr.format(specials.amount)} given. ${specials.waiting} waiting for your review${specials.disputed ? `, ${specials.disputed} disputed` : ""}${specials.offRate ? `, ${specials.offRate} not at 25%` : ""}.`
              : ": none recorded this month."}
          </CardContent>
        </Card>
      ) : null}
      {dbConfigured() ? (
        <Suspense fallback={null}>
          <SpecialCheckLine />
        </Suspense>
      ) : null}
      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Cash in the shops</h2>
      <CashAlerts alerts={escalations?.cashAlerts ?? null} />
      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Needs your attention</h2>
      {escalations ? (
        <>
          {escalations.items.length ? (
            <ul className="mt-2 grid gap-2">
              {escalations.items.map((it) => (
                <li key={it.key}>
                  <Card className="py-0">
                    <CardContent className="px-4 py-3">
                      <Link href={it.href} className="font-medium underline underline-offset-4">{it.title}</Link>
                      <p className="mt-1 text-muted-foreground">{it.detail}</p>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Nothing above {money(escalations.threshold)}, and no control card escalated to you in the last 14 days.</p>
          )}
          {escalations.unread.length ? <p className="mt-2 text-sm text-amber-700">Could not read: {escalations.unread.join(", ")}. Those are not checked here until they load.</p> : null}
          <p className="mt-2 text-xs text-muted-foreground">Single items above {money(escalations.threshold)}: cash not deposited at a shop, a GiftKarte month not matched to a payment, a transfer stuck in the air. This list is the escalation. The same items go to you on WhatsApp only once you turn sending on.</p>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">The escalation list could not be built just now. Reload in a minute.</p>
      )}
      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Goal: Rs 1 crore net a month</h2>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{goal?.closed ? `Audited net, ${goal.closed.month}` : "Audited net"}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{goal?.closed ? money(goal.closed.net) : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {!goal?.closed ? "No audited accounts could be read." : goal.closed.gap > 0 ? `${money(goal.closed.gap)} short of the goal` : `goal passed by ${money(-goal.closed.gap)}`}
              {goal?.waiting.length ? `. Ended, audited accounts not uploaded yet: ${goal.waiting.join(", ")}` : ""}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">This month{goal ? `, ${goal.open}` : ""}</p>
            <p className="mt-1 text-2xl font-semibold">Not closed</p>
            <p className="mt-1 text-xs text-muted-foreground">Net and gap show when the audited accounts have it.</p>
          </CardContent>
        </Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Shop sales this month</p><p className="mt-1 text-2xl font-semibold tabular-nums">{snap?.shopNet == null ? "Not read" : money(snap.shopNet)}</p></CardContent></Card>
      </div>
      {snap?.gl ? <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Ledger this month, before month-end close</h2> : null}
      {snap?.gl ? <LedgerWarning more={caveat?.text} className="mt-2" /> : null}
      {snap?.gl ? (
        <Card className="mt-4 py-0">
          <CardContent className="px-0">
          <Table>
            <TableBody>
              <TableRow><TableCell>Income</TableCell><TableCell className="text-right">{money(snap.gl.income)}</TableCell></TableRow>
              <TableRow><TableCell>Expense</TableCell><TableCell className="text-right">{money(snap.gl.expense)}</TableCell></TableRow>
              <TableRow><TableCell>Net before month-end close</TableCell><TableCell className="text-right">{money(snap.gl.net)}</TableCell></TableRow>
              <TableRow><TableCell>Typed adjustment{snap.typed?.note ? ` · ${snap.typed.note}` : ""}</TableCell><TableCell className="text-right">{snap.typed?.adjustment == null ? "—" : money(snap.typed.adjustment)}</TableCell></TableRow>
              <TableRow><TableCell>Assets</TableCell><TableCell className="text-right">{money(snap.gl.assets)}</TableCell></TableRow>
              <TableRow><TableCell>Liabilities</TableCell><TableCell className="text-right">{money(snap.gl.liabilities)}</TableCell></TableRow>
              <TableRow><TableCell>Equity</TableCell><TableCell className="text-right">{money(snap.gl.equity)}</TableCell></TableRow>
            </TableBody>
          </Table>
          </CardContent>
        </Card>
      ) : null}
      {snap?.gl && snap.typed ? (
        <div className="mt-4">
          <ProfitAdjustment email={email} month={snap.gl.from.slice(6, 10) + "-" + snap.gl.from.slice(0, 2)} typed={snap.typed} back="ceo" flag={q.adj} />
        </div>
      ) : null}
      {snap ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Pasted bank movement</h2>
          <ul className="mt-2 grid gap-2">
            {banks.total === 0 ? <li className="text-sm text-muted-foreground">No statement has been pasted. This is not a live bank balance.</li> : banks.rows.map((b) => (
              <li key={b.label}><Card className="py-0"><CardContent className="px-4 py-3">{b.label} · {b.lines} lines · movement {money(b.movement)}</CardContent></Card></li>
            ))}
          </ul>
          <Pager {...banks} href={(n) => pageHref("/ceo", { e: q.e, note: q.note }, n)} />
        </>
      ) : null}
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Morning brief</h2>
      {q.brief && BRIEF_FLAGS[q.brief] ? <Alert variant={q.brief === "ok" ? "success" : "error"} className="mt-2"><AlertDescription className="text-inherit">{BRIEF_FLAGS[q.brief]}</AlertDescription></Alert> : null}
      {brief ? (
        <Card className="mt-2">
          <CardContent>
            <p className="text-xs text-muted-foreground">Written {pktTime(brief.generated)}{brief.degraded ? " · numbers only, the AI summary was unavailable" : ""}</p>
            <ReadMore text={brief.brief} lines={6} className="mt-2 whitespace-pre-line" />
          </CardContent>
        </Card>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No brief has been written yet.</p>
      )}
      <form action={writeMorningBrief} className="mt-3">
        <Button type="submit" variant="outline" size="sm">Write today&apos;s brief</Button>
      </form>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Strategist</h2>
      {!ceoConfigured() ? <p className="mt-2 text-sm text-muted-foreground">Add GEMINI_API_KEY to mendeez-live/.env.local. Nothing is sent until that key is set.</p> : null}
      <form action={ask} className="mt-3 flex gap-2">
        <Input name="q" required placeholder="Ask from the numbers on this page" className="flex-1" />
        <Button type="submit">Ask</Button>
      </form>
      <ul className="mt-4 grid gap-3">
        {notes.rows.map((n) => (
          <li key={n.at}>
            <Card>
              <CardContent>
                <p className="text-muted-foreground">{n.question}</p>
                <ReadMore text={n.answer ?? ""} lines={3} className="mt-2" />
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Pager {...notes} href={(n) => pageHref("/ceo", { e: q.e, page: q.page }, n, "note")} />
    </Shell>
  );
}

// One line from the special discount cross-check (GTech against the log, last 35 days). It loads on its own, so the page never
// waits for GTech, and it shows nothing when GTech does not answer.
async function SpecialCheckLine() {
  const check = await getSpecialDiscountCheck(undefined).catch(() => null);
  if (!check) return null;
  const unlogged = check.unlogged.length;
  const off = problemRows(check.logged).length;
  const bad = unlogged > 0 || off > 0;
  return (
    <Alert variant={bad ? "error" : "default"} className="mt-2">
      <AlertDescription className="text-inherit">
        <Link href="/outlets/special-discount" className="font-medium underline underline-offset-4">GTech cross-check</Link>
        {bad
          ? `: ${unlogged} bill${unlogged === 1 ? "" : "s"} in GTech with a special-type discount and no log entry, ${off} log entr${off === 1 ? "y" : "ies"} GTech does not back up (last 35 days).`
          : ": no unlogged special-type discounts in GTech, and every logged entry agrees (last 35 days)."}
      </AlertDescription>
    </Alert>
  );
}
