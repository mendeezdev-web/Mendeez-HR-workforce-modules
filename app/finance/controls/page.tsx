import { CONTROLS_STATUS, RESULT, TEAMS } from "@/lib/constants";
import type { CardStatus, ControlReviewDoc } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Disclosure } from "@/components/disclosure";
import { directory, requireModule } from "@/lib/access";
import { assignCard, escalateCard, reviewCard } from "@/lib/actions/finance-controls";
import { pktToday } from "@/lib/finance/periods";
import { loadFinanceControls } from "@/lib/live/finance-controls";
import { readControlReviews } from "@/lib/records/control-reviews";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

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
      {!reviewsRead.ok ? <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">The reviews could not be read, so the review notes are not shown.</AlertDescription></Alert> : null}

      <div className="mt-4 grid gap-3">
        {cards.map((c) => {
          const st = CONTROLS_STATUS[c.status];
          const r = reviews.cards?.[c.key];
          const days = r ? (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.reviewed_at.slice(0, 10)}T00:00:00Z`)) / 864e5 : null;
          const mine = q.c === c.key && result;
          return (
            <section key={c.key} id={`card-${c.key}`}>
              <Card className={`border-l-4 text-base ${st.ring}`}>
                <CardContent>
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
                  {mine ? <Alert variant={result.ok ? "success" : "error"} className="mt-2"><AlertDescription className="text-inherit">{result.text}</AlertDescription></Alert> : null}

                  {c.status !== "grey" ? (
                    <Disclosure summary="Review, escalate or assign" className="mt-3" triggerClassName="py-0 font-normal text-muted-foreground" contentClassName="px-1 pt-3 pb-1">
                      <div className="grid gap-3 md:grid-cols-3">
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
                    </Disclosure>
                  ) : null}
                </CardContent>
              </Card>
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
