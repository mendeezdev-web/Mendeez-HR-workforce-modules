import Link from "next/link";
import { WorkChart } from "@/components/charts";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Heading, Meter, Notice, PersonCell, Pill, Stat, StatGrid, TableCard, count, monthText, pct, rateTone } from "@/components/workforce/ui";
import { requireModule } from "@/lib/access";
import { pktToday } from "@/lib/hr/leave";
import { getReviews, getRoster } from "@/lib/live/workforce";
import { listTasks } from "@/lib/records/tasks";
import { writesWorkforce } from "@/lib/workforce/access";
import { latestReviews, monthsBack, reviewScore, taskMonth, taskStats, teamStats } from "@/lib/workforce/performance";

export const dynamic = "force-dynamic";

type Search = { e?: string; ok?: string; month?: string; dept?: string; q?: string; sort?: string; page?: string };

function requestTime() {
  return Date.now();
}

export default async function PerformancePage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireModule("workforce");
  const q = await searchParams;
  const today = pktToday(requestTime());
  const thisMonth = today.slice(0, 7);
  const months = monthsBack(thisMonth, 12);
  const month = months.includes(q.month || "") ? q.month! : thisMonth;
  const [roster, all, reviewDoc] = await Promise.all([getRoster(), listTasks().catch(() => null), getReviews(month)]);
  const tasks = all || [];
  const inMonth = tasks.filter((t) => taskMonth(t) === month);
  const criteria = roster.settings.criteria;
  const reviews = latestReviews(reviewDoc.reviews);
  const depts = [...new Set(roster.people.map((p) => p.department).filter(Boolean))].sort();
  const find = (q.q || "").trim().toLowerCase();
  const rows = roster.people
    .filter((p) => (!q.dept || p.department === q.dept) && (!find || p.name.toLowerCase().includes(find) || p.id.toLowerCase().includes(find)))
    .map((p) => {
      const review = reviews.get(p.id);
      return { p, stats: p.email ? taskStats(inMonth, p.email, today) : null, score: review ? reviewScore(review.scores, criteria) : null };
    })
    .sort((a, b) =>
      q.sort === "score" ? (b.score ?? -1) - (a.score ?? -1) : q.sort === "overdue" ? (b.stats?.overdue ?? -1) - (a.stats?.overdue ?? -1) : q.sort === "name" ? a.p.name.localeCompare(b.p.name) : (b.stats?.rate ?? -1) - (a.stats?.rate ?? -1) || (b.stats?.assigned ?? 0) - (a.stats?.assigned ?? 0),
    );
  const page = slicePage(rows, readPage(q.page));
  const keep = { month: q.month, dept: q.dept, q: q.q, sort: q.sort };
  const team = teamStats(inMonth, today);
  const scored = rows.filter((r) => r.score != null);
  const trend = monthsBack(thisMonth, 6).map((m) => {
    const of = tasks.filter((t) => taskMonth(t) === m && t.status !== "cancelled");
    return { month: m, assigned: of.length, completed: of.filter((t) => t.status === "done").length };
  });

  return (
    <Shell
      title="Performance"
      email={email}
      info={<>How each person&apos;s work went in a month: the tasks given to them, how many they finished and how many on time, and what their manager scored. Where a person was during a shift is never part of a figure here.</>}
    >
      <Notice e={q.e} ok={q.ok} />
      <form method="get" className="flex flex-wrap items-center gap-2">
        <NativeSelect name="month" defaultValue={month} aria-label="Month" className="w-44">
          {[...months].reverse().map((m) => <NativeSelectOption key={m} value={m}>{monthText(m)}</NativeSelectOption>)}
        </NativeSelect>
        <Input name="q" defaultValue={q.q} placeholder="Name or ID" aria-label="Search people" className="w-44" />
        <NativeSelect name="dept" defaultValue={q.dept || ""} aria-label="Department" className="w-44">
          <NativeSelectOption value="">All departments</NativeSelectOption>
          {depts.map((d) => <NativeSelectOption key={d} value={d}>{d}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="sort" defaultValue={q.sort || ""} aria-label="Order" className="w-48">
          <NativeSelectOption value="">Highest completion first</NativeSelectOption>
          <NativeSelectOption value="score">Highest manager score first</NativeSelectOption>
          <NativeSelectOption value="overdue">Most overdue first</NativeSelectOption>
          <NativeSelectOption value="name">By name</NativeSelectOption>
        </NativeSelect>
        <Button type="submit" variant="outline">Show</Button>
        <Link href={`/workforce/reports/export?kind=performance&month=${month}`} prefetch={false} className="ml-auto text-sm underline underline-offset-4">Download this month (CSV)</Link>
      </form>

      <StatGrid className="mt-4">
        <Stat label="Tasks due in the month" value={count(team.assigned)} sub={monthText(month)} />
        <Stat label="Finished" value={count(team.completed)} />
        <Stat label="Completion rate" value={pct(team.rate)} tone={rateTone(team.rate)} />
        <Stat label="Finished on time" value={pct(team.on_time)} tone={rateTone(team.on_time)} />
        <Stat label="Overdue now" value={count(team.overdue)} tone={team.overdue ? "bad" : "plain"} />
        <Stat label="Evaluated" value={`${scored.length} of ${rows.length}`} sub={scored.length ? `Average ${(scored.reduce((s, r) => s + (r.score || 0), 0) / scored.length).toFixed(1)} of 5` : "No evaluation this month"} />
      </StatGrid>

      <div className="grid gap-x-6 lg:grid-cols-[2fr_1fr]">
        <section>
          <Heading>Work finished, last 6 months</Heading>
          <Card className="mt-2">
            <CardContent>{trend.some((m) => m.assigned) ? <WorkChart months={trend} /> : <p className="py-6 text-center text-sm text-muted-foreground">No task fell due in the last 6 months.</p>}</CardContent>
          </Card>
        </section>
        <section>
          <Heading action={<Link href="/workforce/settings#criteria" className="underline underline-offset-4">Change</Link>}>What a manager scores</Heading>
          <Card className="mt-2">
            <CardContent>
              <ul className="grid gap-1.5">
                {criteria.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2">
                    <span>{c.name}</span>
                    <Pill tone="muted">weight {c.weight}</Pill>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">Each is scored 1 to 5. The overall score is their average by weight. Everyone can read these; a person sees their own shared evaluations on My workspace.</p>
            </CardContent>
          </Card>
        </section>
      </div>

      <Heading>By person, {monthText(month)}</Heading>
      {page.total ? (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead className="text-right">Tasks</TableHead>
                <TableHead className="text-right">Finished</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead>Completion</TableHead>
                <TableHead className="text-right">On time</TableHead>
                <TableHead>Manager score</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.rows.map(({ p, stats, score }) => (
                <TableRow key={p.id}>
                  <TableCell><PersonCell name={p.name} sub={[p.designation, p.department].filter(Boolean).join(", ")} href={`/workforce/employees/${encodeURIComponent(p.id)}?tab=performance`} /></TableCell>
                  {stats ? (
                    <>
                      <TableCell className="text-right tabular-nums">{stats.assigned}</TableCell>
                      <TableCell className="text-right tabular-nums">{stats.completed}</TableCell>
                      <TableCell className={stats.overdue ? "text-right text-red-700 tabular-nums dark:text-red-400" : "text-right tabular-nums"}>{stats.overdue}</TableCell>
                      <TableCell><Meter value={stats.rate} tone={rateTone(stats.rate) === "bad" ? "bad" : rateTone(stats.rate) === "warn" ? "warn" : "good"} /></TableCell>
                      <TableCell className="text-right tabular-nums">{pct(stats.on_time)}</TableCell>
                    </>
                  ) : (
                    <TableCell colSpan={5} className="text-muted-foreground">No login linked, so no tasks</TableCell>
                  )}
                  <TableCell>{score == null ? <span className="text-muted-foreground">Not evaluated</span> : <Pill tone={score >= 4 ? "good" : score >= 3 ? "info" : "warn"}>{score} of 5</Pill>}</TableCell>
                  <TableCell>{writesWorkforce(email) && month === thisMonth ? <Link href={`/workforce/employees/${encodeURIComponent(p.id)}?tab=performance`} className="text-sm underline underline-offset-4">{score == null ? "Evaluate" : "Open"}</Link> : null}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      ) : (
        <Empty title={roster.people.length ? "Nobody matches these filters" : "No employees yet"}>{roster.people.length ? "Clear a filter to see more people." : "The list comes from the payroll file on HR."}</Empty>
      )}
      <Pager {...page} href={(n) => pageHref("/workforce/performance", keep, n)} />
      <p className="mt-3 text-xs text-muted-foreground">A task counts in the month it is due, or for a task without a date in the month it was made. Cancelled tasks are left out of the completion rate. {all ? "" : "The tasks could not be read just now, so the task figures are empty."}</p>
    </Shell>
  );
}
