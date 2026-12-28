import Link from "next/link";
import { PAGE_SIZE, TASK_SORTS, TEAMS } from "@/lib/constants";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Disclosure } from "@/components/disclosure";
import { Shell } from "@/components/shell";
import { TaskFields } from "@/components/task-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createTask, moveTask } from "@/lib/actions/tasks";
import { directory, person, requireModule, shopLock } from "@/lib/access";
import { listTasks } from "@/lib/records/tasks";
import { DEFAULT_TASK_VIEW, filterTasks, isOverdue, mayTask, orderTasks, pktDay, taskKpis } from "@/lib/tasks-rules";

export const dynamic = "force-dynamic";

type Search = { e?: string; saved?: string; page?: string; q?: string; who?: string; team?: string; status?: string; priority?: string; sort?: string };

const nameOf = (email: string) => (email ? person(email)?.name || (email.includes("@") ? email.split("@")[0] : email) : "—");
const dueText = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit", timeZone: "UTC" }) : "—");

/** The time of this request (kept in a function so the render stays pure for the linter). */
function requestTime() {
  return Date.now();
}

export default async function TasksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireModule("tasks");
  const q = await searchParams;
  const me = email.toLowerCase();
  const shop = shopLock(email);
  // a shop login only has the tasks it was given or made
  const all = (await listTasks()).filter((t) => mayTask(t, me, shop));
  const now = requestTime();
  const today = pktDay(now);
  const people = directory().filter((p) => p.active && !p.shop).map((p) => ({ email: p.email, name: p.name }));

  // The screen opens on the signed-in person's open tasks, sorted by due date (as the live dashboard does).
  const who = q.who === undefined ? me : q.who === "all" ? "" : q.who;
  const status = q.status === undefined ? DEFAULT_TASK_VIEW.status : q.status === "all" ? "" : q.status;
  const sort = q.sort || DEFAULT_TASK_VIEW.sort;
  const rows = orderTasks(filterTasks(all, { search: q.q, assignee: who, team: q.team, status, priority: q.priority }), sort);
  const page = slicePage(rows, readPage(q.page));
  const kpi = taskKpis(all, me, now);
  const keep = { q: q.q, who: q.who, team: q.team, status: q.status, priority: q.priority, sort: q.sort };

  const tiles: [string, number, boolean][] = [
    ["Overdue", kpi.overdue, kpi.overdue > 0],
    ["To do", kpi.todo, false],
    ["In progress", kpi.doing, false],
    ["Blocked", kpi.blocked, false],
    ["Done (last 30 days)", kpi.done, false],
    ["My open tasks", kpi.mine, false],
  ];

  return (
    <Shell title="Tasks" email={email} info={shop ? <>The tasks you were given and the ones you made.</> : <>One list for every team. Saved on this server. The consultant page reads the ones that are overdue or blocked.</>}>
      {q.e ? <Card><CardContent className="text-destructive">That task was not saved. It needs a title and a person it is assigned to.</CardContent></Card> : null}
      {q.saved ? <Card><CardContent>Saved.</CardContent></Card> : null}

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map(([label, n, hot]) => (
          <Card key={label} size="sm">
            <CardContent>
              <p className={`text-2xl font-semibold ${hot ? "text-destructive" : ""}`}>{n}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-4 py-0">
        <CardContent className="px-0">
          <Disclosure summary="New task" triggerClassName="p-4" contentClassName="pb-0">
            <form action={createTask} className="grid gap-3 p-4 pt-0">
              <TaskFields people={people} me={me} />
              <Button className="w-fit" type="submit">Add task</Button>
            </form>
          </Disclosure>
        </CardContent>
      </Card>

      <form method="get" className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
        <Input name="q" defaultValue={q.q} placeholder="Search tasks..." className="lg:col-span-2" />
        <NativeSelect name="who" defaultValue={q.who === undefined ? me : q.who} className="w-full" aria-label="Assignee">
          <NativeSelectOption value="all">All assignees</NativeSelectOption>
          {shop ? <NativeSelectOption value={me}>{nameOf(me)}</NativeSelectOption> : null}
          {people.map((p) => (
            <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect name="team" defaultValue={q.team || ""} className="w-full" aria-label="Department">
          <NativeSelectOption value="">All departments</NativeSelectOption>
          {TEAMS.map((t) => (
            <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect name="status" defaultValue={q.status || "open"} className="w-full" aria-label="Status">
          <NativeSelectOption value="open">Open (not done)</NativeSelectOption>
          <NativeSelectOption value="todo">To do</NativeSelectOption>
          <NativeSelectOption value="doing">In progress</NativeSelectOption>
          <NativeSelectOption value="blocked">Blocked</NativeSelectOption>
          <NativeSelectOption value="done">Done</NativeSelectOption>
          <NativeSelectOption value="all">All</NativeSelectOption>
        </NativeSelect>
        <NativeSelect name="priority" defaultValue={q.priority || ""} className="w-full" aria-label="Priority">
          <NativeSelectOption value="">Any priority</NativeSelectOption>
          {["high", "medium", "low"].map((p) => (
            <NativeSelectOption key={p} value={p}>{p}</NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect name="sort" defaultValue={sort} className="w-full" aria-label="Sort">
          {TASK_SORTS.map((s) => (
            <NativeSelectOption key={s.id} value={s.id}>{s.label}</NativeSelectOption>
          ))}
        </NativeSelect>
        <Button type="submit" variant="outline" className="w-fit">Apply</Button>
      </form>

      <Card className="mt-4 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10" />
                <TableHead>Title</TableHead>
                <TableHead>Assignee</TableHead>
                <TableHead>Created by</TableHead>
                <TableHead>Dept</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.total === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-muted-foreground">No tasks match these filters.</TableCell>
                </TableRow>
              ) : (
                page.rows.map((t) => {
                  const done = t.status === "done";
                  const overdue = !done && isOverdue(t.due, today);
                  return (
                    <TableRow key={t.id} className={done ? "opacity-60" : ""}>
                      <TableCell>
                        <form action={moveTask}>
                          <input type="hidden" name="id" value={t.id} />
                          <input type="hidden" name="status" value={done ? "todo" : "done"} />
                          <input type="hidden" name="back" value={pageHref("/tasks", keep, page.page)} />
                          <Button type="submit" variant="outline" size="icon-sm" aria-label={done ? "Reopen" : "Mark done"} title={done ? "Reopen" : "Mark done"}>
                            {done ? "✓" : ""}
                          </Button>
                        </form>
                      </TableCell>
                      <TableCell className="max-w-md whitespace-normal">
                        <Link href={`/tasks/${encodeURIComponent(t.id)}`} className="font-medium underline-offset-4 hover:underline">{t.title}</Link>
                        {t.description ? <p className="mt-0.5 text-xs text-muted-foreground">{t.description.slice(0, 90)}{t.description.length > 90 ? "…" : ""}</p> : null}
                      </TableCell>
                      <TableCell>{nameOf(t.owner)}</TableCell>
                      <TableCell className="text-muted-foreground">{nameOf(t.createdBy || t.assignedBy)}</TableCell>
                      <TableCell className="text-muted-foreground">{t.team}</TableCell>
                      <TableCell><Badge variant={t.priority === "high" ? "destructive" : "secondary"}>{t.priority}</Badge></TableCell>
                      <TableCell><Badge variant="outline">{t.status}</Badge></TableCell>
                      <TableCell>{overdue ? <Badge variant="destructive">OVERDUE · {dueText(t.due)}</Badge> : dueText(t.due)}</TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...page} href={(n) => pageHref("/tasks", keep, n)} />
      <p className="mt-2 text-xs text-muted-foreground">{PAGE_SIZE} tasks to a page.</p>
    </Shell>
  );
}
