import { NOTES_FALLBACK, PLAN_FALLBACK } from "@/lib/constants";
import type { PlanMonth } from "@/lib/types";
import Link from "next/link";
import { FallbackNote } from "@/components/fallback-note";
import { ReadMore } from "@/components/read-more";
import { addPlanNoteAction, closePlanNoteAction } from "@/lib/actions/ecom-report";
import { isAdminEmail, loadCampaignPlan, loadPlanNotes, planAccess } from "@/lib/live/ecom-plan";
import { fallbackFor } from "@/lib/live/fallback-state";
import { Banner, DataTable, Panel, int } from "./common";

const TEXTAREA = "mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm";
const BTN = "rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground";

function pktMonth() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 7);
}

function fmtAt(s: string) {
  return s ? s.slice(0, 16).replace("T", " ") : "";
}

// The plan is written by hand and saved in the app, so a missing list or field must not break the whole tab.
function tidy(m: PlanMonth): PlanMonth {
  return {
    ...m,
    ecom: {
      target: m.ecom?.target ?? "",
      ads_budget: m.ecom?.ads_budget ?? "",
      sms_budget: m.ecom?.sms_budget ?? "",
      steer_by: m.ecom?.steer_by ?? "",
      last_year: m.ecom?.last_year,
    },
    rules: m.rules ?? [],
    weeks: (m.weeks ?? []).map((w) => ({ ...w, lead_with: w.lead_with ?? [] })),
    ads: {
      title: m.ads?.title ?? "Ads",
      split: m.ads?.split ?? [],
      tests: m.ads?.tests ?? [],
      land_on: m.ads?.land_on ?? "",
      report_weekly: m.ads?.report_weekly ?? [],
      data_gap: m.ads?.data_gap,
    },
    stock: {
      title: m.stock?.title ?? "Stock",
      as_of: m.stock?.as_of ?? "",
      note: m.stock?.note ?? "",
      cols: m.stock?.cols ?? [],
      rows: m.stock?.rows ?? [],
      warning: m.stock?.warning,
    },
    open: m.open ?? [],
    state: m.state ?? "",
    state_note: m.state_note ?? "",
    idea: m.idea ?? "",
  };
}

function Bullets({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((s, i) => (
        <li key={i}>
          <ReadMore text={s} lines={2} />
        </li>
      ))}
    </ul>
  );
}

function MonthBody({ m }: { m: PlanMonth }) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          {m.month} · {m.runs}
        </p>
        <h3 className="mt-1 text-lg font-semibold">{m.chapter}</h3>
        <div className="mt-1 flex min-w-0 gap-1 text-sm">
          <span className="shrink-0 font-medium">{m.state}.</span>
          <ReadMore text={m.state_note ?? ""} lines={3} className="min-w-0 flex-1" />
        </div>
        {m.next_chapter ? <p className="mt-1 text-xs text-muted-foreground">Next: {m.next_chapter}</p> : null}
        <ReadMore text={m.idea ?? ""} lines={3} className="mt-3 text-sm" />
      </section>

      <Panel title="Targets and budgets">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Sales target</p>
            <p className="mt-1 text-sm">{m.ecom.target || "Not set"}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Ads budget</p>
            <p className="mt-1 text-sm">{m.ecom.ads_budget || "Not set"}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">SMS budget</p>
            <p className="mt-1 text-sm">{m.ecom.sms_budget || "Not set"}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Steer by</p>
            <ReadMore text={m.ecom.steer_by} lines={2} className="mt-1 text-sm" />
          </div>
        </div>
        {m.ecom.last_year ? <ReadMore text={`Last year: ${m.ecom.last_year}`} lines={2} className="mt-3 text-xs text-muted-foreground" /> : null}
      </Panel>

      {m.rules.length ? (
        <Panel title="Rules">
          <Bullets items={m.rules} empty="No rules listed." />
        </Panel>
      ) : null}

      {m.weeks.length ? (
        <Panel title="Weeks">
          <DataTable
            cols={[{ label: "Dates" }, { label: "Theme" }, { label: "Message" }, { label: "Lead with" }, { label: "Why" }]}
            rows={m.weeks.map((w) => [w.dates, w.theme, w.message, w.lead_with.join(", "), w.why])}
          />
        </Panel>
      ) : null}

      <Panel title={m.ads.title} sub={m.ads.land_on ? `Land on: ${m.ads.land_on}` : null}>
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Split</p>
            <Bullets items={m.ads.split} empty="No split listed yet." />
          </div>
          <div>
            <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Tests</p>
            <Bullets items={m.ads.tests} empty="No tests listed yet." />
          </div>
        </div>
        {m.ads.report_weekly.length ? (
          <div className="mt-4">
            <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Report weekly</p>
            <Bullets items={m.ads.report_weekly} empty="" />
          </div>
        ) : null}
        {m.ads.data_gap ? <ReadMore text={m.ads.data_gap} lines={2} className="mt-3 text-xs text-amber-700" /> : null}
      </Panel>

      {m.stock.rows.length ? (
        <Panel title={m.stock.title} sub={m.stock.as_of ? `as of ${m.stock.as_of}` : null}>
          <DataTable cols={m.stock.cols.map((c) => ({ label: c }))} rows={m.stock.rows.map((r) => r.map((v) => (typeof v === "number" ? int(v) : v)))} />
          {m.stock.note ? <ReadMore text={m.stock.note} lines={2} className="mt-2 text-xs text-muted-foreground" /> : null}
          {m.stock.warning ? <ReadMore text={m.stock.warning} lines={2} className="mt-2 text-xs text-amber-700" /> : null}
        </Panel>
      ) : null}

      {m.open.length ? (
        <Panel title="Open questions">
          <Bullets items={m.open} empty="" />
        </Panel>
      ) : null}
    </div>
  );
}

export async function PlanView({ email, month }: { email: string; month?: string }) {
  if (!planAccess(email)) {
    return <Banner tone="info">The campaign plan is for the marketing, creative and e-commerce teams.</Banner>;
  }
  const { plan } = await loadCampaignPlan();
  const { notes, ok } = await loadPlanNotes(email);

  // A plan or notes row that is not saved yet, or cannot be read, is marked in the lib; the tab shows the reason.
  const reason = [fallbackFor(PLAN_FALLBACK), fallbackFor(NOTES_FALLBACK)].filter(Boolean).join(" ");
  const note = <FallbackNote text={reason || null} />;

  if (!plan) {
    return (
      <>
        {note}
        <p className="mt-4 text-sm text-muted-foreground">The campaign plan is not available in the app yet.</p>
      </>
    );
  }

  const months = plan.months.filter((m) => m && typeof m.month === "string").map(tidy);
  const monthKeys = months.map((m) => m.month);
  const selected =
    months.find((m) => m.month === month) ?? months.find((m) => m.month >= pktMonth()) ?? months[0];

  if (!selected) {
    return (
      <>
        {note}
        <p className="mt-4 text-sm text-muted-foreground">The campaign plan has no months in it yet.</p>
      </>
    );
  }

  const admin = isAdminEmail(email);
  const shown = notes.filter((n) => n.month === selected.month);
  const open = shown.filter((n) => !n.done);
  const closed = shown.filter((n) => n.done);

  return (
    <>
      {note}
      <p className="mt-4 text-sm text-muted-foreground">
        The campaign plan for the next two months, with its questions and ideas. The plan is written on the marketing side and is read-only here.
        Saved in the app. Last updated {plan.updated}.
      </p>

      <nav className="mt-4 flex flex-wrap gap-1" aria-label="Plan months">
        {monthKeys.map((k) => (
          <Link
            key={k}
            href={`/ecom-report?view=plan&month=${k}`}
            className={`rounded-full px-3 py-1 text-xs ring-1 ring-foreground/10 ${selected.month === k ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}
          >
            {k}
          </Link>
        ))}
      </nav>

      <div className="mt-4">
        <MonthBody m={selected} />
      </div>

      <Panel title="Questions and ideas" sub={ok ? `for ${selected.month}` : "the notes are not available, so the list may be incomplete"}>
        <form action={addPlanNoteAction} className="space-y-2 border-b border-foreground/10 pb-4">
          <input type="hidden" name="month" value={selected.month} />
          <label className="block text-xs text-muted-foreground">
            Question or idea
            <textarea name="text" required minLength={3} maxLength={600} rows={3} className={TEXTAREA} placeholder="Write it in one or two lines" />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" name="confirm" value="yes" required className="size-4" />
            Confirm: save this note to the shared plan notes
          </label>
          <button type="submit" className={BTN}>
            Save note
          </button>
        </form>

        {open.length ? (
          <ul className="mt-4 space-y-3">
            {open.map((n) => (
              <li key={n.id} className="text-sm">
                <ReadMore text={n.text} lines={3} />
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {n.by} · {fmtAt(n.at)}
                </p>
                {n.mine || admin ? (
                  <form action={closePlanNoteAction} className="mt-1 flex items-center gap-2">
                    <input type="hidden" name="id" value={n.id} />
                    <input type="hidden" name="month" value={selected.month} />
                    <label className="flex items-center gap-1 text-xs text-muted-foreground">
                      <input type="checkbox" name="confirm" value="yes" required className="size-3.5" />
                      Confirm close
                    </label>
                    <button type="submit" className="text-xs underline underline-offset-4">
                      Mark done
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">No open notes for this month.</p>
        )}

        {closed.length ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-xs text-muted-foreground">Done ({closed.length})</summary>
            <ul className="mt-2 space-y-2">
              {closed.map((n) => (
                <li key={n.id} className="text-xs text-muted-foreground">
                  <span className="line-through">{n.text}</span> · {n.by} · done by {n.done_by ?? "someone"}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </Panel>
    </>
  );
}
