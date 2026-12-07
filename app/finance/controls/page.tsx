import Link from "next/link";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { directory, requireModule } from "@/lib/access";
import { assignCard, escalateCard, reviewCard } from "@/lib/actions/finance-controls";
import type { CardStatus } from "@/lib/finance/controls";
import { pktToday } from "@/lib/finance/periods";
import { loadFinanceControls } from "@/lib/live/finance-controls";
import { readControlReviews, type ControlReviewDoc } from "@/lib/records/control-reviews";
import { TEAMS } from "@/lib/records/tasks";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const STATUS: Record<CardStatus, { label: string; ring: string; text: string }> = {
  red: { label: "Red", ring: "border-l-red-600", text: "text-red-700" },
  amber: { label: "Amber", ring: "border-l-amber-500", text: "text-amber-700" },
  green: { label: "OK", ring: "border-l-emerald-600", text: "text-emerald-700" },
  grey: { label: "Not measured", ring: "border-l-muted-foreground/40", text: "text-muted-foreground" },
};

const RESULT: Record<string, { text: string; ok: boolean }> = {
  reviewed: { text: "Marked reviewed.", ok: true },
  escalated: { text: "Escalated. It is on the owner's task list as high priority. Nothing was sent on WhatsApp.", ok: true },
  assigned: { text: "Task created.", ok: true },
  note: { text: "Write what you checked before marking the card reviewed.", ok: false },
  who: { text: "Choose an active person to assign the task to.", ok: false },
  team: { text: "Choose a team for the task.", ok: false },
  what: { text: "Say what should be done.", ok: false },
  save: { text: "The database did not answer. Nothing was saved.", ok: false },
};

// Control cards, red first: each control's value from the live feeds, its rule and its owner, with three actions:
// mark reviewed, escalate to the owner, assign a task. Finance module only.
export default async function ControlsPage({ searchParams }: { searchParams: Promise<{ r?: string; c?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const today = pktToday();

  const [{ cards, source }, reviewsRead] = await Promise.all([
    loadFinanceControls(),
    readControlReviews().then((v) => ({ ok: true as const, v }), () => ({ ok: false as const, v: null })),
  ]);
  const reviews: ControlReviewDoc = reviewsRead.v?.doc ?? {};
  const escalations = (reviews.escalations ?? []).slice(-5).reverse();
  const people = directory().filter((p) => p.active && !p.shop);
  const count = (s: CardStatus) => cards.filter((c) => c.status === s).length;
  const result = q.r ? RESULT[q.r] : null;

  return (
    <Shell title="Finance: control cards" email={email}>
      <FinanceNav active="controls" />
      <p className="mt-3 text-sm text-muted-foreground">
        {count("red")} red · {count("amber")} amber · {count("green")} OK · {count("grey")} not measured. Values come from the live feeds; thresholds
        from the <Link href="/config" className="underline">finance_controls</Link> setting
        {source === "defaults" ? " (not saved yet, so the old screen's thresholds are used)" : ""}. A review counts as fresh for 7 days.
      </p>
      {!reviewsRead.ok ? <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">The reviews could not be read, so the review notes are not shown.</p> : null}

      <div className="mt-4 grid gap-3">
        {cards.map((c) => {
          const st = STATUS[c.status];
          const r = reviews.cards?.[c.key];
          const days = r ? (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.reviewed_at.slice(0, 10)}T00:00:00Z`)) / 864e5 : null;
          const mine = q.c === c.key && result;
          return (
            <section key={c.key} id={`card-${c.key}`} className={`rounded-xl border-l-4 bg-card p-4 text-card-foreground ring-1 ring-foreground/10 ${st.ring}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-medium">
                  <span className={`mr-2 text-xs uppercase tracking-wide ${st.text}`}>{st.label}</span>
                  {c.title}
                </h2>
                <Link href={c.href} className="text-xs underline">Open the source</Link>
              </div>
              <p className="mt-1 text-sm">{c.value}</p>
              <p className="mt-1 text-xs text-muted-foreground">Rule: {c.rule}. Owner: {c.owner}.</p>
              {r ? (
                <p className="mt-2 text-xs">
                  <span className={days != null && days <= 7 ? "text-emerald-700" : "text-muted-foreground"}>
                    Reviewed by {r.reviewed_by_name || r.reviewed_by} on {r.reviewed_at.slice(0, 10)}
                    {days != null && days > 7 ? " (older than 7 days)" : ""}
                  </span>
                  {r.note ? `: ${r.note}` : ""}
                </p>
              ) : null}
              {mine ? <p className={`mt-2 rounded-md px-3 py-2 text-sm ${result.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{result.text}</p> : null}

              {c.status !== "grey" ? (
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-muted-foreground">Review, escalate or assign</summary>
                  <div className="mt-3 grid gap-3 md:grid-cols-3">
                    <form action={reviewCard} className="grid gap-2">
                      <input type="hidden" name="card" value={c.key} />
                      <Input name="note" placeholder="What you checked, what happens next" maxLength={500} required aria-label={`${c.title}: review note`} />
                      <Button type="submit" variant="outline">Mark reviewed</Button>
                    </form>
                    <form action={escalateCard} className="grid gap-2">
                      <input type="hidden" name="card" value={c.key} />
                      <input type="hidden" name="title" value={c.title} />
                      <input type="hidden" name="value" value={c.value.slice(0, 400)} />
                      <Input name="note" placeholder="Note for Ata (optional)" maxLength={500} aria-label={`${c.title}: escalation note`} />
                      <Button type="submit" variant="outline">Escalate to Ata</Button>
                    </form>
                    <form action={assignCard} className="grid gap-2">
                      <input type="hidden" name="card" value={c.key} />
                      <input type="hidden" name="title" value={c.title} />
                      <input type="hidden" name="status" value={c.status} />
                      <NativeSelect name="to" required defaultValue="" aria-label={`${c.title}: assign to`}>
                        <NativeSelectOption value="">Assign to</NativeSelectOption>
                        {people.map((p) => (
                          <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>
                        ))}
                      </NativeSelect>
                      <NativeSelect name="team" defaultValue="finance" aria-label={`${c.title}: team`}>
                        {TEAMS.map((t) => (
                          <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>
                        ))}
                      </NativeSelect>
                      <Input name="what" placeholder="What should be done (one line)" maxLength={120} required aria-label={`${c.title}: task`} />
                      <Input name="due" type="date" aria-label={`${c.title}: due date`} />
                      <Button type="submit" variant="outline">Assign task</Button>
                    </form>
                  </div>
                </details>
              ) : null}
            </section>
          );
        })}
      </div>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Recent escalations</h2>
      {escalations.length ? (
        <ul className="mt-2 grid gap-1 text-sm">
          {escalations.map((e, i) => (
            <li key={i}>
              {e.at.slice(0, 10)} · {e.by_name || e.by}: <span className="font-medium">{e.title}</span>
              {e.note ? `: ${e.note}` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">None yet.</p>
      )}
    </Shell>
  );
}
