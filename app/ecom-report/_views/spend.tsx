import { Info } from "@/components/info";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BILLING_FALLBACK } from "@/lib/constants";
import type { AdSpendRow, BillingItem, NextLine } from "@/lib/types";
import { FallbackNote } from "@/components/fallback-note";
import { ReadMore } from "@/components/read-more";
import { saveAdSpendAction } from "@/lib/actions/ad-budgets";
import { maySetAdBudgets } from "@/lib/ad-budgets";
import { adSpendRows, mayEnterAdSpend } from "@/lib/live/ad-spend";
import { addBillingLineAction, saveBillingLineAction } from "@/lib/actions/ecom-report";
import { billingAccess, cardAccess, loadBillingEcom, loadCardSummary, loadMarketingLedger, toolRows } from "@/lib/live/ecom-spend";
import { fallbackFor } from "@/lib/live/fallback-state";
import { Banner, DataTable, Kpi, Panel, int, money, pct, rsC } from "./common";

// Current month in PKT, as YYYY-MM (the legacy pages work in PKT).
function pktMonth() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 7);
}

function Confirm({ text }: { text: string }) {
  return (
    <Label className="text-xs leading-normal font-normal text-muted-foreground">
      <Checkbox name="confirm" value="yes" required />
      {text}
    </Label>
  );
}

/** Budgets are set by Ata and finance; everybody else here sees them and types what was charged. */
function BillingRow({ item, month, mayBudget }: { item: BillingItem; month: string; mayBudget: boolean }) {
  const actual = item.actuals?.[month]?.amount_pkr ?? null;
  const budget = item.budget_pkr ?? null;
  const left = budget != null ? budget - (actual ?? 0) : null;
  return (
    <form action={saveBillingLineAction} className="flex flex-wrap items-center gap-2 py-2">
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="month" value={month} />
      <div className="min-w-[180px] flex-1">
        <p className="text-sm">{item.platform}</p>
        <p className="text-xs text-muted-foreground">
          {item.category} · {(item.billing_cycle ?? "").replace("_", " ")}
          {left != null ? ` · ${money(left)} left` : ""}
        </p>
      </div>
      {mayBudget ? (
        <Label className="text-xs leading-normal font-normal text-muted-foreground">
          Budget a month
          <Input name="budget" type="number" min="0" step="1" defaultValue={budget ?? ""} placeholder="Rs" className="w-32 text-right tabular-nums" />
        </Label>
      ) : (
        <p className="text-xs text-muted-foreground">Budget {money(budget)}</p>
      )}
      <Label className="text-xs leading-normal font-normal text-muted-foreground">
        Charged in {month}
        <Input name="actual" type="number" min="0" step="1" defaultValue={actual ?? ""} placeholder="Rs" className="w-32 text-right tabular-nums" />
      </Label>
      <Confirm text="Confirm this change" />
      <Button type="submit">Save</Button>
    </form>
  );
}

function AdSpendLine({ row, month, canEnter }: { row: AdSpendRow; month: string; canEnter: boolean }) {
  const left = row.budget != null && row.actual ? row.budget - row.actual.amount_pkr : null;
  return (
    <form action={saveAdSpendAction} className="flex flex-wrap items-center gap-2 py-2">
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="channel" value={row.id} />
      <div className="min-w-[180px] flex-1">
        <p className="text-sm">{row.label}</p>
        <p className="text-xs text-muted-foreground">
          Budget {money(row.budget)}
          {left != null ? (left < 0 ? ` · ${money(-left)} over` : ` · ${money(left)} left`) : ""}
          {row.actual ? ` · typed by ${row.actual.by}` : ""}
        </p>
      </div>
      {canEnter ? (
        <>
          <Label className="text-xs leading-normal font-normal text-muted-foreground">
            Spent in {month}
            <Input name="amount" type="number" min="0" step="1" defaultValue={row.actual?.amount_pkr ?? ""} placeholder="Rs" className="w-32 text-right tabular-nums" />
          </Label>
          <Button type="submit">Save</Button>
        </>
      ) : (
        <p className="text-sm tabular-nums">Spent {money(row.actual?.amount_pkr)}</p>
      )}
    </form>
  );
}

export async function SpendView({ email }: { email: string }) {
  const month = pktMonth();
  const ledger = loadMarketingLedger();
  const canBilling = billingAccess(email);
  const billing = canBilling ? await loadBillingEcom(email) : null;
  const showCard = cardAccess(email);
  const mayBudget = maySetAdBudgets(email);
  const ads = await adSpendRows(month).catch(() => null);
  const card = showCard ? await loadCardSummary(email) : null;

  const tools = billing && billing.source !== "none" ? toolRows(billing.items, month) : null;

  // A tools list that is not saved yet, or cannot be read, is marked in the lib and shown on the tab.
  const note = <FallbackNote text={canBilling ? fallbackFor(BILLING_FALLBACK) : null} />;

  // The ledger is built for one month. If the month has rolled over, the figures are last month's.
  const stale = ledger && ledger.month !== month ? ledger : null;
  const nextLines: NextLine[] = (ledger?.next_month as { lines?: NextLine[] } | undefined)?.lines ?? [];

  return (
    <>
      {note}
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">What each line may spend this month, what it has spent so far, and what is left.</Info></p>

      {stale ? (
        <Banner>
          The marketing ledger is for {stale.month} and was built {stale.generated}. This is {month}, so the figures below are {stale.month}&apos;s until the ledger is rebuilt.
        </Banner>
      ) : null}

      {ledger ? (
        <>
          <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label={`Ad budget · ${ledger.month}`} value={rsC(ledger.totals.ads.budget)} sub={`spent ${rsC(ledger.totals.ads.spent)} · ${pct(ledger.totals.ads.used_pct, 0)} used`} />
            <Kpi label={`SMS budget · ${ledger.month}`} value={rsC(ledger.totals.sms.budget)} sub={`spent ${rsC(ledger.totals.sms.spent)} · ${pct(ledger.totals.sms.used_pct, 0)} used`} />
            <Kpi
              label="Left across marketing"
              value={rsC(ledger.totals.all.left)}
              sub={`${pct(ledger.month_elapsed_pct, 0)} of the month gone`}
              tone={(ledger.totals.all.used_pct ?? 0) > ledger.month_elapsed_pct ? "warn" : "good"}
            />
            <Kpi
              label={`Next month, set so far · ${ledger.next_month.month}`}
              value={rsC(ledger.next_month.total)}
              sub={`ads ${rsC(ledger.next_month.ads_budget)} · SMS ${rsC(ledger.next_month.sms_budget)}`}
            />
          </section>

          <Panel title="Marketing" sub={`${ledger.month} · ad platforms and SMS`}>
            <DataTable
              cols={[{ label: "Line" }, { label: "Group" }, { label: "Budget", right: true }, { label: "Spent", right: true }, { label: "Left", right: true }, { label: "Used", right: true }, { label: "Basis" }]}
              rows={ledger.lines.map((l) => [l.label, l.group, money(l.budget), money(l.spent), money(l.left), pct(l.used_pct, 0), <span key="b" className="text-xs text-muted-foreground">{l.basis}</span>])}
            />
            {ledger.notes?.length ? (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                {ledger.notes.map((n, i) => (
                  <li key={i}>
                    <ReadMore text={n} lines={2} />
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>

          {nextLines.length ? (
            <Panel title={`Next month · ${ledger.next_month.month}`} sub={`budgets already set · total ${rsC(ledger.next_month.total)}`}>
              <DataTable
                cols={[{ label: "Line" }, { label: "Group" }, { label: "Budget", right: true }, { label: "Share of ads", right: true }]}
                rows={nextLines.map((l) => [l.label, l.group, money(l.budget), l.share_pct == null ? "—" : `${l.share_pct}%`])}
              />
            </Panel>
          ) : null}
          {ledger.next_month.note ? <ReadMore text={ledger.next_month.note} lines={2} className="mt-3 text-xs text-muted-foreground" /> : null}
        </>
      ) : (
        <Panel title={`Ads and SMS · ${month}`} sub="Ata and finance set the budget · the e-com team enters what was really spent">
          {!ads ? (
            <p className="text-sm text-amber-700">The budgets or the spend could not be read. Open the page again.</p>
          ) : (
            <>
              {ads.hasTargets ? null : <p className="mb-2 text-sm text-amber-700">No ad budget is set for {month} yet.</p>}
              <div className="divide-y divide-foreground/10">
                {ads.rows.map((r) => (
                  <AdSpendLine key={r.id} row={r} month={month} canEnter={mayEnterAdSpend(email)} />
                ))}
              </div>
            </>
          )}
        </Panel>
      )}

      {canBilling ? (
        <Panel title="Tools and subscriptions" sub="only the team sees this part · saving a change needs the confirm box">
          {!billing || billing.source === "none" ? (
            <p className="text-sm text-muted-foreground">The tools and subscriptions list is not available in the app yet.</p>
          ) : (
            <>
              {tools && tools.paid.length ? (
                <div className="divide-y divide-foreground/10">
                  {tools.paid.map((item) => (
                    <BillingRow key={item.id} item={item} month={month} mayBudget={mayBudget} />
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No paid tools yet. Add one below.</p>
              )}
              {tools && tools.free.length ? (
                <p className="mt-3 text-xs text-muted-foreground">Free: {tools.free.map((f) => f.platform).join(", ")}</p>
              ) : null}
              <form action={addBillingLineAction} className="mt-4 flex flex-wrap items-end gap-2 border-t border-foreground/10 pt-4">
                <input type="hidden" name="month" value={month} />
                <Label className="text-xs leading-normal font-normal text-muted-foreground">
                  New line
                  <Input name="name" required maxLength={120} placeholder="e.g. influencer fee" className="w-56" />
                </Label>
                {mayBudget ? (
                  <Label className="text-xs leading-normal font-normal text-muted-foreground">
                    Budget a month
                    <Input name="budget" type="number" min="0" step="1" placeholder="Rs" className="w-32 text-right tabular-nums" />
                  </Label>
                ) : null}
                <Label className="text-xs leading-normal font-normal text-muted-foreground">
                  Charged in {month}
                  <Input name="actual" type="number" min="0" step="1" placeholder="Rs" className="w-32 text-right tabular-nums" />
                </Label>
                <Confirm text="Confirm adding this line" />
                <Button type="submit">Add line</Button>
              </form>
            </>
          )}
        </Panel>
      ) : null}

      {showCard ? (
        <Panel title="Card: what was actually paid" sub="only the admin and the finance head see this part · upload stays on the Finance card page">
          {card && card.rows > 0 ? (
            <>
              <p className="text-sm">
                Balance on card: <b>{card.balance_usd == null ? "—" : `USD ${card.balance_usd.toFixed(2)}`}</b>
                {card.last_upload ? <span className="text-muted-foreground"> · last upload {card.last_upload.last_date} ({card.last_upload.rows} rows)</span> : null}
              </p>
              {/* months are sorted newest first, so the first two are the latest. */}
              {card.months.slice(0, 2).map((m) => (
                <div key={m.month} className="mt-4">
                  <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">
                    {m.month} · {rsC(m.pkr)} (USD {m.usd.toFixed(2)})
                  </p>
                  <DataTable
                    cols={[{ label: "Line" }, { label: "Group" }, { label: "Charges", right: true }, { label: "USD", right: true }, { label: "PKR", right: true }]}
                    rows={m.lines.map((l) => [l.label, l.group, int(l.n), l.usd.toFixed(2), money(l.pkr)])}
                    empty="No card charges this month."
                  />
                </div>
              ))}
              {card.doubles.length ? (
                <p className="mt-3 text-xs text-amber-700">
                  {card.doubles.length} possible double charge{card.doubles.length === 1 ? "" : "s"} (same merchant, same amount, within 3 days) to check.
                </p>
              ) : null}
              {card.unknown.length ? (
                <p className="mt-3 text-xs text-amber-700">{card.unknown.length} charge descriptions are not yet classified.</p>
              ) : null}
              <ReadMore text={card.cost_note ?? ""} lines={2} className="mt-2 text-xs text-muted-foreground" />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No card upload yet. Upload the card statement on the Finance card page.</p>
          )}
        </Panel>
      ) : null}

      {!canBilling && !showCard ? (
        <Banner tone="info">Tools, subscriptions and the card view are for the team and finance.</Banner>
      ) : null}
    </>
  );
}
