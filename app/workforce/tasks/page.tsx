import Link from "next/link";
import { TASK_BRIEF_MAX, TASK_PRIORITIES, TASK_PRIORITY_LABEL, TASK_SORTS, TEAMS, WF_AGENT_LABEL } from "@/lib/constants";
import { Disclosure } from "@/components/disclosure";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { TaskFields } from "@/components/task-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { AgentsBusy } from "@/components/workforce/agents-busy";
import { Empty, Heading, Meter, Notice, PersonCell, Pill, PriorityPill, Stat, StatGrid, TableCard, TaskStatusPill, count, dayText, pct, rateTone, whenText } from "@/components/workforce/ui";
import { createTask } from "@/lib/actions/tasks";
import { dropPlanAction, givePlanAction, planTasksAction } from "@/lib/actions/workforce";
import { geminiConfigured } from "@/lib/api/gemini";
import { directory, person, requireModule } from "@/lib/access";
import { listTasks } from "@/lib/records/tasks";
import { getRoster, getTaskPlan } from "@/lib/live/workforce";
import { filterTasks, isOpenTask, isOverdue, orderTasks, pktDay } from "@/lib/tasks-rules";
import { writesWorkforce } from "@/lib/workforce/access";
import { taskPeople, taskStats, teamStats } from "@/lib/workforce/performance";

export const dynamic = "force-dynamic";
// the task agents answer on this page's address, and three Gemini calls can take a minute or two
export const maxDuration = 300;

const SURE_TEXT = { high: "Sure of the person", medium: "Fairly sure of the person", low: "Not sure of the person" } as const;
const PLAN_BUSY = "The agents are at work: one splits what you wrote into tasks, one picks the person for each, one checks each against your words. This can take a minute. Keep this page open.";

type Search = { e?: string; ok?: string; saved?: string; page?: string; q?: string; who?: string; dept?: string; team?: string; status?: string; priority?: string; sort?: string };

function requestTime() {
  return Date.now();
}

const nameOf = (email: string) => (email ? person(email)?.name || email.split("@")[0] : "–");

export default async function TeamTasksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireModule("workforce");
  const q = await searchParams;
  const today = pktDay(requestTime());
  const writes = writesWorkforce(email);
  const [all, roster, plan] = await Promise.all([listTasks().catch(() => null), getRoster(), writes ? getTaskPlan(email) : null]);
  const tasks = all || [];
  const people = directory().filter((p) => p.active && !p.shop).map((p) => ({ email: p.email, name: p.name }));
  // an employee's department is the payroll file's; a task's own "department" is the team it was filed under
  const deptOf = new Map(roster.people.filter((p) => p.email).map((p) => [p.email, p.department]));
  const depts = [...new Set(deptOf.values())].filter(Boolean).sort();
  const status = q.status === undefined ? "open" : q.status === "all" ? "" : q.status;
  const sort = q.sort || "due";
  const rows = orderTasks(
    filterTasks(tasks, { search: q.q, assignee: q.who, team: q.team, status, priority: q.priority, today }).filter((t) => !q.dept || taskPeople(t).some((e) => deptOf.get(e) === q.dept)),
    sort,
  );
  const page = slicePage(rows, readPage(q.page));
  const keep = { q: q.q, who: q.who, dept: q.dept, team: q.team, status: q.status, priority: q.priority, sort: q.sort };
  const team = teamStats(tasks, today);
  const load = people
    .map((p) => ({ ...p, stats: taskStats(tasks, p.email, today) }))
    .filter((p) => p.stats.pending > 0)
    .sort((a, b) => b.stats.overdue - a.stats.overdue || b.stats.pending - a.stats.pending);

  return (
    <Shell title="Team tasks" email={email} info={<>Everyone&apos;s tasks, for the people who manage them. Give a task to one person or to several, and follow it by employee, department, priority and status. Each person&apos;s own list is the Tasks page.</>}>
      <Notice e={q.e === "1" ? undefined : q.e} ok={q.ok} />
      {q.e === "1" ? (
        <Alert variant="warning" className="mb-4">
          <AlertDescription className="text-inherit">That task was not saved. It needs a title and a person it is assigned to. Urgent, Cancelled and a second person on a task also need the database file 0034_workforce.sql to be run.</AlertDescription>
        </Alert>
      ) : null}
      {!all ? (
        <Alert variant="warning" className="mb-4">
          <AlertDescription className="text-inherit">The tasks could not be read just now. Reload in a minute.</AlertDescription>
        </Alert>
      ) : null}

      <StatGrid>
        <Stat label="Open" value={count(team.pending)} href={pageHref("/workforce/tasks", { status: "open" }, 1)} />
        <Stat label="Overdue" value={count(team.overdue)} tone={team.overdue ? "bad" : "plain"} href={pageHref("/workforce/tasks", { status: "overdue" }, 1)} />
        <Stat label="Urgent and open" value={count(tasks.filter((t) => isOpenTask(t) && t.priority === "urgent").length)} tone={tasks.some((t) => isOpenTask(t) && t.priority === "urgent") ? "warn" : "plain"} href={pageHref("/workforce/tasks", { status: "open", priority: "urgent" }, 1)} />
        <Stat label="Completed" value={count(team.completed)} href={pageHref("/workforce/tasks", { status: "done" }, 1)} />
        <Stat label="Completion rate" value={pct(team.rate)} tone={rateTone(team.rate)} />
        <Stat label="On time" value={pct(team.on_time)} sub="Of finished tasks with a due date" tone={rateTone(team.on_time)} />
      </StatGrid>

      {writes && plan ? (
        <Card id="plan" className="mt-4">
          <CardContent className="grid gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium">The agents&apos; plan: {plan.items.length} {plan.items.length === 1 ? "task" : "tasks"} for you to check</p>
              <span className="text-xs text-muted-foreground">{whenText(plan.at)}, filed under {plan.team}</span>
            </div>
            <p className="line-clamp-3 text-sm whitespace-pre-line text-muted-foreground">{plan.brief}</p>
            <form action={givePlanAction} className="grid gap-3">
              {plan.items.map((item) => (
                <div key={item.id} className="grid gap-2 rounded-lg border p-3">
                  <div className="flex items-center gap-3">
                    <Checkbox name={`pick_${item.id}`} defaultChecked={!!item.owner} aria-label="Give this task" />
                    <Input name={`text_${item.id}`} defaultValue={item.text} maxLength={200} required aria-label="Task" />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <NativeSelect name={`owner_${item.id}`} defaultValue={item.owner} className="w-full" aria-label="Assigned to">
                      <NativeSelectOption value="">Nobody picked yet</NativeSelectOption>
                      {people.map((p) => <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>)}
                    </NativeSelect>
                    <Input name={`due_${item.id}`} type="date" defaultValue={item.due} aria-label="Due" />
                    <NativeSelect name={`priority_${item.id}`} defaultValue={item.priority} className="w-full" aria-label="Priority">
                      {[...TASK_PRIORITIES].reverse().map((p) => <NativeSelectOption key={p} value={p}>{TASK_PRIORITY_LABEL[p]}</NativeSelectOption>)}
                    </NativeSelect>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Pill tone={item.sure === "high" ? "good" : item.sure === "medium" ? "warn" : "bad"}>{SURE_TEXT[item.sure]}</Pill>
                    <Pill tone={item.checked ? "good" : "warn"}>{item.checked ? "Found in what you wrote" : "Not checked against what you wrote"}</Pill>
                    {item.why ? <span>{item.why}</span> : null}
                  </div>
                  {item.quote ? <p className="text-xs text-muted-foreground">From your words: &ldquo;{item.quote}&rdquo;</p> : null}
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit">Give the ticked tasks</Button>
                <span className="text-xs text-muted-foreground">Each person gets an alert. A task without a person is not given: pick one first.</span>
              </div>
            </form>
            <form action={dropPlanAction}>
              <Button type="submit" variant="outline" size="sm">Discard this plan</Button>
            </form>
            {plan.steps.length ? (
              <Disclosure summary="How this was worked out" triggerClassName="py-1 text-sm text-muted-foreground" contentClassName="pb-0">
                <ul className="grid gap-1.5 text-sm">
                  {plan.steps.map((s) => (
                    <li key={s.agent} className="flex flex-wrap items-center gap-2">
                      <Pill tone={s.ok ? "good" : "warn"}>{WF_AGENT_LABEL[s.agent]}</Pill>
                      <span>{s.note}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{Math.max(1, Math.round(s.ms / 1000))} s</span>
                    </li>
                  ))}
                  <li className="text-xs text-muted-foreground">The orchestrator ran the planning agent first, then the assigning and checking agents together, and put their answers into one list. A task the checking agent did not find in your words was dropped.</li>
                </ul>
              </Disclosure>
            ) : null}
            <p className="text-xs text-muted-foreground">Planned by an AI model (Google Gemini). Nothing is given to anyone until you press the button.</p>
          </CardContent>
        </Card>
      ) : null}

      {writes && !plan ? (
        <Card id="plan" className="mt-4 py-0">
          <CardContent className="px-0">
            <Disclosure summary="Assign with agents" triggerClassName="p-4" contentClassName="pb-0">
              <form action={planTasksAction} className="grid gap-3 p-4 pt-0">
                {!geminiConfigured() ? (
                  <Alert variant="warning">
                    <AlertDescription className="text-inherit">Gemini is not set up on this server (GEMINI_API_KEY), so the agents cannot run yet.</AlertDescription>
                  </Alert>
                ) : null}
                <Label className="grid content-start gap-1 leading-normal font-normal">
                  <span className="text-muted-foreground">Write what needs doing, in your own words. Name the person where you know who it is for.</span>
                  <Textarea name="brief" rows={5} required minLength={20} maxLength={TASK_BRIEF_MAX} placeholder={"We open the new shop on the 20th. Ali to confirm the fixtures by Friday. Someone from marketing should get the launch posts ready, and the stock has to be counted before opening day."} className="field-sizing-fixed" />
                </Label>
                <Label className="grid content-start gap-1 leading-normal font-normal sm:max-w-xs">
                  <span className="text-muted-foreground">File the tasks under</span>
                  <NativeSelect name="team" defaultValue="general" className="w-full">
                    {TEAMS.map((t) => <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>)}
                  </NativeSelect>
                </Label>
                <Label className="flex items-start gap-2 leading-normal font-normal">
                  <Checkbox name="assign" className="mt-0.5" />
                  <span>Give the clear tasks straight away: the ones where you named a person and the checking agent found the task in your words. Everything else waits here for you to check.</span>
                </Label>
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit">Plan and assign</Button>
                  <AgentsBusy text={PLAN_BUSY} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Three AI agents work under one orchestrator: one splits your words into tasks, one picks the person for each from their job, department and how many open tasks they have, and one checks each task against what you wrote. What you write, and the names, jobs and departments of the head-office logins, are sent to Google Gemini.
                </p>
              </form>
            </Disclosure>
          </CardContent>
        </Card>
      ) : null}

      {writes ? (
        <Card className="mt-4 py-0">
          <CardContent className="px-0">
            <Disclosure summary="Give a task" triggerClassName="p-4" contentClassName="pb-0">
              <form action={createTask} className="grid gap-3 p-4 pt-0">
                <input type="hidden" name="back" value="/workforce/tasks" />
                <TaskFields people={people} me={email.toLowerCase()} />
                <Button className="w-fit" type="submit">Give task</Button>
                <p className="text-xs text-muted-foreground">Everyone it is given to gets an alert, and a reminder on the day it is due.</p>
              </form>
            </Disclosure>
          </CardContent>
        </Card>
      ) : null}

      <form method="get" className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
        <Input name="q" defaultValue={q.q} placeholder="Search tasks" aria-label="Search tasks" />
        <NativeSelect name="who" defaultValue={q.who || ""} className="w-full" aria-label="Employee">
          <NativeSelectOption value="">All employees</NativeSelectOption>
          {people.map((p) => <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="dept" defaultValue={q.dept || ""} className="w-full" aria-label="Employee's department">
          <NativeSelectOption value="">All departments</NativeSelectOption>
          {depts.map((d) => <NativeSelectOption key={d} value={d}>{d}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="priority" defaultValue={q.priority || ""} className="w-full" aria-label="Priority">
          <NativeSelectOption value="">Any priority</NativeSelectOption>
          {[...TASK_PRIORITIES].reverse().map((p) => <NativeSelectOption key={p} value={p}>{TASK_PRIORITY_LABEL[p]}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="status" defaultValue={q.status || "open"} className="w-full" aria-label="Status">
          <NativeSelectOption value="open">Open (not finished)</NativeSelectOption>
          <NativeSelectOption value="todo">Pending</NativeSelectOption>
          <NativeSelectOption value="doing">In progress</NativeSelectOption>
          <NativeSelectOption value="blocked">Blocked</NativeSelectOption>
          <NativeSelectOption value="overdue">Overdue</NativeSelectOption>
          <NativeSelectOption value="done">Completed</NativeSelectOption>
          <NativeSelectOption value="cancelled">Cancelled</NativeSelectOption>
          <NativeSelectOption value="all">All</NativeSelectOption>
        </NativeSelect>
        <NativeSelect name="sort" defaultValue={sort} className="w-full" aria-label="Sort">
          {TASK_SORTS.map((s) => <NativeSelectOption key={s.id} value={s.id}>{s.label}</NativeSelectOption>)}
        </NativeSelect>
        <div className="flex gap-2">
          <NativeSelect name="team" defaultValue={q.team || ""} className="w-full" aria-label="Filed under">
            <NativeSelectOption value="">Any team</NativeSelectOption>
            {TEAMS.map((t) => <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>)}
          </NativeSelect>
          <Button type="submit" variant="outline">Apply</Button>
        </div>
      </form>

      {page.total ? (
        <TableCard className="mt-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Assigned to</TableHead>
                <TableHead>Given by</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.rows.map((t) => {
                const overdue = isOpenTask(t) && isOverdue(t.due, today);
                return (
                  <TableRow key={t.id} className={isOpenTask(t) ? "" : "opacity-60"}>
                    <TableCell className="max-w-md whitespace-normal">
                      <Link href={`/tasks/${encodeURIComponent(t.id)}`} className="font-medium underline-offset-4 hover:underline">{t.title}</Link>
                      <span className="block text-xs text-muted-foreground">{t.team}</span>
                    </TableCell>
                    <TableCell className="whitespace-normal">{[t.owner, ...t.assignees].map(nameOf).join(", ")}</TableCell>
                    <TableCell className="text-muted-foreground">{nameOf(t.createdBy || t.assignedBy)}</TableCell>
                    <TableCell><PriorityPill priority={t.priority} /></TableCell>
                    <TableCell><TaskStatusPill status={t.status} overdue={overdue} /></TableCell>
                    <TableCell className={overdue ? "text-red-700 tabular-nums dark:text-red-400" : "tabular-nums"}>{t.due ? dayText(t.due) : "–"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableCard>
      ) : (
        <Empty title={tasks.length ? "No tasks match these filters" : "No tasks yet"} className="mt-4">{tasks.length ? "Clear a filter to see more." : "Give the first task above."}</Empty>
      )}
      <Pager {...page} href={(n) => pageHref("/workforce/tasks", keep, n)} />

      <Heading>Who is carrying what</Heading>
      {load.length ? (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Open</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead className="text-right">Completed</TableHead>
                <TableHead>Completion rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {load.slice(0, 15).map((p) => (
                <TableRow key={p.email}>
                  <TableCell><PersonCell name={p.name || p.email} sub={deptOf.get(p.email)} href={pageHref("/workforce/tasks", { who: p.email }, 1)} /></TableCell>
                  <TableCell className="text-right tabular-nums">{p.stats.pending}</TableCell>
                  <TableCell className={p.stats.overdue ? "text-right text-red-700 tabular-nums dark:text-red-400" : "text-right tabular-nums"}>{p.stats.overdue}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.stats.completed}</TableCell>
                  <TableCell><Meter value={p.stats.rate} tone={rateTone(p.stats.rate) === "bad" ? "bad" : rateTone(p.stats.rate) === "warn" ? "warn" : "good"} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      ) : (
        <Empty title="Nobody has an open task" />
      )}
    </Shell>
  );
}
