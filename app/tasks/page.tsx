import { TASK_STATUSES, TEAMS } from "@/lib/constants";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { SubmitMenu } from "@/components/submit-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createTask, moveTask } from "@/lib/actions/tasks";
import { Shell } from "@/components/shell";
import { listTasks } from "@/lib/records/tasks";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ e?: string; page?: string; done?: string }> }) {
  const email = await requireModule("tasks");
  const q = await searchParams;
  const tasks = await listTasks();
  const open = slicePage(tasks.filter((t) => t.status !== "done"), readPage(q.page));
  const done = slicePage(tasks.filter((t) => t.status === "done"), readPage(q.done));

  return (
    <Shell title="Tasks" email={email}>
      <p className="text-sm text-muted-foreground">One list for every team. Saved on this server. The consultant page reads the ones that are overdue or blocked.</p>
      {q.e ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">Add a title before saving.</p> : null}
      <form action={createTask} className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 grid gap-3 sm:grid-cols-2">
        <Input name="title" required placeholder="What needs doing" className="sm:col-span-2" />
        <FieldSelect name="team" defaultValue="general" options={TEAMS.map((t) => ({ value: t, label: t }))} />
        <FieldSelect name="priority" defaultValue="medium" options={["high", "medium", "low"].map((t) => ({ value: t, label: t }))} />
        <Input name="owner" placeholder="Owner" />
        <Input name="due" type="date" />
        <Button className="w-fit" type="submit">Add task</Button>
      </form>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Open · {open.total}</h2>
      <ul className="mt-2 grid gap-3">
        {open.total === 0 ? <li className="text-sm text-muted-foreground">Nothing open.</li> : open.rows.map((t) => (
          <li key={t.id} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">
            <p className="font-medium">{t.title}</p>
            <p className="text-muted-foreground mt-1">{t.team} · {t.priority} · {t.status}{t.owner ? ` · ${t.owner}` : ""}{t.due ? ` · due ${t.due}` : ""}</p>
            <form id={`task-${t.id}`} action={moveTask} className="mt-3">
              <input type="hidden" name="id" value={t.id} />
              <SubmitMenu form={`task-${t.id}`} label="Move" name="status" items={TASK_STATUSES.filter((s) => s !== t.status).map((s) => ({ value: s, label: s }))} />
            </form>
          </li>
        ))}
      </ul>
      <Pager {...open} href={(n) => pageHref("/tasks", { e: q.e, done: q.done }, n)} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Done</h2>
      <ul className="mt-2 grid gap-2">
        {done.rows.map((t) => (
          <li key={t.id} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 px-4 py-3 text-sm">{t.title} <span className="text-muted-foreground">· {t.team}</span></li>
        ))}
      </ul>
      <Pager {...done} href={(n) => pageHref("/tasks", { e: q.e, page: q.page }, n, "done")} />
    </Shell>
  );
}
