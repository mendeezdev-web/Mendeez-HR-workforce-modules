import { Suspense } from "react";
import { Disclosure } from "@/components/disclosure";
import { Info } from "@/components/info";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { decidesFinance, requireModule } from "@/lib/access";
import { explainDifference } from "@/lib/actions/tie-out";
import { OLD_NEW_ITEMS, TIEOUT_LIMIT, TIEOUT_PAGE_DAYS, TIEOUT_REASON, TIEOUT_RUN } from "@/lib/constants";
import { passMark, unexplained } from "@/lib/finance/old-new";
import { pktToday } from "@/lib/finance/periods";
import { loadTieReport, oldReadMissing, recentTieoutLines, tieoutMissing } from "@/lib/live/tie-out";
import type { TieStatus, TieoutDay, TieoutDayState, TieoutLine } from "@/lib/types";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const money = (n: number | null) => (n == null ? "" : `${n < 0 ? "-" : ""}Rs ${Math.abs(n).toLocaleString("en-PK")}`);
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const when = (at: string) => new Date(at).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const GREEN = "bg-emerald-100 text-emerald-800";
const AMBER = "bg-amber-100 text-amber-800";
const RED = "bg-red-100 text-red-800";
const GREY = "bg-muted text-muted-foreground";

const CHECK: Record<TieStatus, { label: string; cls: string }> = {
  ok: { label: "Agrees", cls: GREEN },
  amber: { label: "Different times", cls: AMBER },
  red: { label: "Does not agree", cls: RED },
  skipped: { label: "Not compared", cls: GREY },
};
const DAY: Record<TieoutDayState, { label: string; cls: string }> = {
  clean: { label: "No difference to explain", cls: GREEN },
  explained: { label: "Explained", cls: GREEN },
  open: { label: "Needs a reason", cls: RED },
  not_compared: { label: "Not compared", cls: AMBER },
  missing: { label: "No run", cls: GREY },
};
const ERRORS: Record<string, string> = {
  role: "Only the finance roles can explain a difference.",
  short: `Write the reason in at least ${TIEOUT_REASON.min} characters.`,
  gone: "That difference was not found. Reload the page.",
  save: "The reason was not saved: the database did not answer. Try again.",
};

// Tie-out: whether the screens of this app agree with each other, and whether this app agrees with the old dashboard,
// day by day, until the old one can be switched off. Finance module only.
export default async function TieOutPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const missing = oldReadMissing();
  const stored = await recentTieoutLines().then((lines) => ({ lines, problem: "" }), (e) => ({ lines: null, problem: tieoutMissing(e) ? "table" : "read" }));
  const run = stored.lines ? passMark(stored.lines, pktToday(), TIEOUT_PAGE_DAYS) : null;
  const canExplain = decidesFinance(email);
  // days before the first run are not listed as missing: the comparison had not started
  const started = run?.days.findIndex((d) => d.lines.length) ?? -1;
  const days = run && started >= 0 ? run.days.slice(started).reverse() : [];

  return (
    <Shell title="Finance: tie-out" email={email}>
      <FinanceNav active="tie-out" />
      {q.ok ? <Alert variant="success" className="mt-3"><AlertDescription className="text-inherit">The reason is saved. The difference stays on record.</AlertDescription></Alert> : null}
      {q.e && ERRORS[q.e] ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{ERRORS[q.e]}</AlertDescription></Alert> : null}

      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Can the old dashboard be switched off?</h2>
      {missing.length ? (
        <Alert variant="warning" className="mt-2">
          <AlertDescription className="text-inherit">Not set up: the old dashboard&apos;s figures cannot be read until {missing.join(" and ")} {missing.length > 1 ? "are" : "is"} set on the server. No day is compared until then.</AlertDescription>
        </Alert>
      ) : null}
      {stored.problem ? (
        <Alert variant={stored.problem === "table" ? "warning" : "error"} className="mt-2">
          <AlertDescription className="text-inherit">
            {stored.problem === "table" ? "Not set up: 0031_tie_out.sql has not been run in Supabase, so no comparison can be stored." : "The stored comparisons could not be read from the database, so the count is not shown."}
          </AlertDescription>
        </Alert>
      ) : null}
      {run ? (
        <Card className="mt-2">
          <CardContent>
            <p className="text-xl font-semibold tabular-nums">{run.clean} of {TIEOUT_RUN.needed} working days</p>
            <p className={`mt-1 text-sm ${run.passed ? "text-emerald-700" : "text-muted-foreground"}`}>
              {run.passed ? "Passed: " : "Not yet: "}
              {run.clean} working days without an unexplained difference, in the {TIEOUT_RUN.days} days from {dayLabel(run.from)} to {dayLabel(run.to)}.
              {run.full ? "" : ` The comparison has not been running for ${TIEOUT_RUN.days} days yet.`}
              {run.since > run.from ? ` The count started again on ${dayLabel(run.since)}, after an unexplained difference.` : ""}{" "}
              <Info label="How it is counted">
                A working day is Monday to Saturday. It passes with {TIEOUT_RUN.needed} of them, once the comparison has run for {TIEOUT_RUN.days} days. An unexplained difference starts the count again on the next day, on a Sunday too. A day that was not compared does not count. Writing the reason puts the day back in the count.
              </Info>
            </p>
          </CardContent>
        </Card>
      ) : null}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">
        Old against new, day by day{" "}
        <Info>
          Each closed day, and the month up to it, as the old dashboard saved it and as this app shows it. Every difference is kept. One above {TIEOUT_LIMIT.pct}% or Rs {TIEOUT_LIMIT.rupees.toLocaleString("en-PK")}, whichever is larger, needs a reason.
        </Info>
      </h2>
      {!canExplain ? <p className="mt-2 text-sm text-muted-foreground">Finance writes the reasons. Your login can read them.</p> : null}
      {run && !days.length ? <p className="mt-2 text-sm text-muted-foreground">No day has been compared yet.</p> : null}
      <div className="mt-2 grid gap-3">
        {days.map((d) => <Day key={d.day} d={d} canExplain={canExplain} />)}
      </div>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">
        The 12 checks inside this app{" "}
        <Info>
          Two screens that show the same sales must agree, for yesterday and for the month up to yesterday. A check is red when both were read within {TIEOUT_LIMIT.sameRunMinutes} minutes and still differ. The shop tills read finished days again every 6 hours, so a late bill can make them differ for that long.
        </Info>
      </h2>
      <Suspense fallback={<p className="mt-2 text-sm text-muted-foreground">Reading the feeds…</p>}>
        <Checks />
      </Suspense>
    </Shell>
  );
}

async function Checks() {
  const { checks } = await loadTieReport();
  return (
    <Card className="mt-2 py-0">
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Check</TableHead>
              <TableHead>First screen</TableHead>
              <TableHead>Second screen</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead>Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {checks.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="min-w-56 whitespace-normal">
                  <span className="font-medium">{c.title}</span>
                  {c.note ? <span className="block text-xs text-muted-foreground">{c.note}</span> : null}
                  {c.shops.map((s) => (
                    <span key={s.name} className="block text-xs text-muted-foreground">{s.name}: {money(s.left)} against {money(s.right)}</span>
                  ))}
                </TableCell>
                {[c.left, c.right].map((s, i) => (
                  <TableCell key={i} className="whitespace-normal">
                    <span className="tabular-nums">{money(s.value)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {s.name}{s.at ? `, ${s.at.slice(5)}` : ""}
                      {i === 1 && c.gift ? `, with ${money(c.gift)} GiftKarte bills` : ""}
                    </span>
                  </TableCell>
                ))}
                <TableCell className="text-right tabular-nums">{money(c.diff)}</TableCell>
                <TableCell><Badge className={CHECK[c.status].cls}>{CHECK[c.status].label}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Day({ d, canExplain }: { d: TieoutDay; canExplain: boolean }) {
  const differ = d.lines.filter((l) => l.status === "different");
  const over = differ.filter((l) => l.counts);
  const small = differ.filter((l) => !l.counts);
  const open = d.lines.filter(unexplained).length;
  // a later run of the same day may have managed what the first could not
  const done = new Set(d.lines.filter((l) => l.status !== "not_compared").map((l) => l.item));
  const not = d.lines.filter((l) => l.status === "not_compared" && !done.has(l.item));
  return (
    <section id={`day-${d.day}`}>
      <Card>
        <CardContent>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium">{dayLabel(d.day)}{d.working ? "" : ", not a working day"}</h3>
            <Badge className={DAY[d.state].cls}>{DAY[d.state].label}</Badge>
          </div>
          {d.state === "missing" ? <p className="mt-1 text-sm text-muted-foreground">The comparison did not run for this day.</p> : null}
          {not.map((l) => (
            <p key={l.id} className="mt-1 text-sm text-amber-700">{OLD_NEW_ITEMS[l.item]}: {l.why}</p>
          ))}
          {over.map((l) => <Difference key={l.id} l={l} canExplain={canExplain} others={open - (unexplained(l) ? 1 : 0)} />)}
          {small.length ? (
            <Disclosure summary={`${small.length} inside the limit`} className="mt-2" triggerClassName="py-0 font-normal text-muted-foreground" contentClassName="px-1 pt-2 pb-1">
              <ul className="grid gap-1 text-sm">
                {small.map((l) => <li key={l.id}><Figures l={l} /></li>)}
              </ul>
            </Disclosure>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}

function Figures({ l }: { l: TieoutLine }) {
  return (
    <span className="tabular-nums">
      <span className="font-medium">{l.shop_name || OLD_NEW_ITEMS[l.item]}</span>
      {l.shop_name ? <span className="text-muted-foreground">, {l.item.endsWith("_day") ? "the day" : "month to date"}</span> : null}: old {money(l.old_value)}, new {money(l.new_value)}, difference {money(l.difference)}
    </span>
  );
}

function Difference({ l, canExplain, others }: { l: TieoutLine; canExplain: boolean; others: number }) {
  const open = unexplained(l);
  return (
    <div className="mt-3 border-t pt-3 text-sm">
      <p className={open ? "text-red-700" : ""}><Figures l={l} /></p>
      <p className="text-xs text-muted-foreground">Old refreshed {l.old_as_of}, new read {l.new_as_of}.</p>
      {l.reasons.map((r) => (
        <p key={r.id} className="mt-1 wrap-anywhere whitespace-pre-wrap">{r.reason} <span className="text-xs text-muted-foreground">{r.by_name || r.by_email}, {when(r.at)}</span></p>
      ))}
      {canExplain ? (
        <Disclosure summary={open ? "Write the reason" : "Add another reason"} className="mt-2" triggerClassName="py-0 font-normal text-muted-foreground" contentClassName="px-1 pt-2 pb-1">
          <form action={explainDifference} className="grid gap-2">
            <input type="hidden" name="id" value={l.id} />
            <Label htmlFor={`why-${l.id}`}>Why do they differ?</Label>
            <Textarea id={`why-${l.id}`} name="reason" rows={2} required minLength={TIEOUT_REASON.min} maxLength={TIEOUT_REASON.max} className="field-sizing-fixed" />
            {others > 0 ? (
              <Label className="gap-1 leading-normal font-normal">
                <Checkbox name="whole_day" value="on" /> The same reason for the other {others} open on this day
              </Label>
            ) : null}
            <div><Button type="submit">Save reason</Button></div>
          </form>
        </Disclosure>
      ) : null}
    </div>
  );
}
