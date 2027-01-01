import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { TaskFields } from "@/components/task-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, Heading, Notice, PriorityPill, TaskStatusPill } from "@/components/workforce/ui";
import { commentTask, linkTask, saveTask } from "@/lib/actions/tasks";
import { directory, person, requireModule } from "@/lib/access";
import { editsTask, seesTask } from "@/lib/task-access";
import { getTask, taskEvents } from "@/lib/records/tasks";
import { isOpenTask, isOverdue, pktDay } from "@/lib/tasks-rules";
import { repliesAbout } from "@/lib/whatsapp/replies";

export const dynamic = "force-dynamic";

const when = (iso: string) => (iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const nameOf = (email: string) => (email ? person(email)?.name || email : "");

/** The time of this request (kept in a function so the render stays pure for the linter). */
function requestTime() {
  return Date.now();
}

export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("tasks");
  const { id } = await params;
  const q = await searchParams;
  const task = await getTask(decodeURIComponent(id));
  if (!task || !seesTask(email, task)) notFound();
  const mayEdit = editsTask(email, task);
  const [replies, events] = await Promise.all([repliesAbout("task", task.id), taskEvents(task.id).catch(() => ({ ready: true, rows: [] }))]);
  const people = directory().filter((p) => p.active && !p.shop).map((p) => ({ email: p.email, name: p.name }));
  const lines = [
    task.createdBy || task.assignedBy ? `Given by ${nameOf(task.createdBy || task.assignedBy)} on ${when(task.at)}` : `Made on ${when(task.at)}`,
    task.updatedAt ? `Last changed ${when(task.updatedAt)}${task.updatedBy ? ` by ${nameOf(task.updatedBy)}` : ""}` : "",
    task.completedAt ? `Completed on ${when(task.completedAt)}` : "",
    task.answeredAt ? `Answered ${when(task.answeredAt)}${task.answeredBy ? ` by ${nameOf(task.answeredBy)}` : ""}` : "",
  ].filter(Boolean);
  const links = events.rows.filter((ev) => ev.kind === "link");
  const talk = events.rows.filter((ev) => ev.kind !== "link");
  const overdue = isOpenTask(task) && isOverdue(task.due, pktDay(requestTime()));
  const here = `/tasks/${encodeURIComponent(task.id)}`;

  return (
    <Shell title={`Task: ${task.title.slice(0, 60)}`} email={email}>
      <Link href="/tasks" className="text-sm underline underline-offset-4">Back to tasks</Link>
      {q.e === "1" ? (
        <Alert variant="destructive" className="mt-4 rounded-xl p-4">
          <AlertDescription className="text-inherit">That was not saved. It needs a title and a person it is assigned to. Urgent, Cancelled and a second person on a task also need the database file 0034_workforce.sql to be run.</AlertDescription>
        </Alert>
      ) : (
        <Notice e={q.e} ok={q.ok} className="mt-4 mb-0" />
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <TaskStatusPill status={task.status} overdue={overdue} />
        <PriorityPill priority={task.priority} />
        <span className="text-sm text-muted-foreground">
          For {[task.owner, ...task.assignees].map(nameOf).join(", ")}
          {task.due ? `, due ${task.due}` : ", no due date"}
        </span>
      </div>
      <form action={saveTask} className="mt-3">
        <Card className="text-base">
          <CardContent className="grid gap-3">
            <input type="hidden" name="id" value={task.id} />
            <input type="hidden" name="back" value={here} />
            <TaskFields people={people} task={task} me={email.toLowerCase()} />
            {task.responseType === "short" ? (
              <Label className="grid gap-1 leading-normal font-normal">
                <span className="text-muted-foreground">Answer</span>
                <Textarea name="answer" defaultValue={task.answer} rows={3} className="field-sizing-fixed" />
              </Label>
            ) : task.answer ? (
              <p className="text-sm"><span className="text-muted-foreground">Answer: </span>{task.answer}</p>
            ) : null}
            <div className="text-xs text-muted-foreground">{lines.map((l) => <p key={l}>{l}</p>)}</div>
            {mayEdit ? <Button className="w-fit" type="submit">Save task</Button> : <p className="text-sm text-muted-foreground">Only the person who gave this task, or the people it is assigned to, can change it.</p>}
          </CardContent>
        </Card>
      </form>

      <Heading>Supporting documents</Heading>
      <Card className="mt-2">
        <CardContent className="grid gap-3">
          {links.length ? (
            <ul className="grid gap-2">
              {links.map((ev) => (
                <li key={ev.id} className="flex flex-wrap items-baseline gap-x-2">
                  {/* a link inside the app (the meeting a task came from) opens here; anything else in a new tab */}
                  {ev.meta?.url?.startsWith("/") ? (
                    <Link href={ev.meta.url} className="font-medium underline underline-offset-4">{ev.body}</Link>
                  ) : (
                    <a href={ev.meta?.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4 wrap-anywhere">{ev.body}</a>
                  )}
                  <span className="text-xs text-muted-foreground">added by {nameOf(ev.by)}, {when(ev.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{events.ready ? "No documents yet." : "Links, comments and history need the database file 0034_workforce.sql to be run."}</p>
          )}
          {mayEdit && events.ready ? (
            <form action={linkTask} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input type="hidden" name="id" value={task.id} />
              <Input name="url" type="url" required placeholder="https:// link to the file, sheet or folder" maxLength={600} aria-label="Link" />
              <Input name="name" placeholder="What it is (optional)" maxLength={160} aria-label="Name of the document" />
              <Button type="submit" variant="outline">Add link</Button>
            </form>
          ) : null}
          <p className="text-xs text-muted-foreground">A document is added as a link to where it is kept (a sheet, a drive folder, a design). Files cannot be uploaded to a task yet.</p>
        </CardContent>
      </Card>

      <Heading>Comments and history</Heading>
      {mayEdit && events.ready ? (
        <Card className="mt-2">
          <CardContent>
            <form action={commentTask} className="grid gap-2">
              <input type="hidden" name="id" value={task.id} />
              <Textarea name="body" required rows={2} maxLength={4000} placeholder="Write a comment or an update. The others on the task get an alert." aria-label="Comment" className="field-sizing-fixed" />
              <Button type="submit" className="w-fit">Add comment</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
      {talk.length ? (
        <ol className="mt-3 grid gap-3">
          {[...talk].reverse().map((ev) => (
            <li key={ev.id} className="flex gap-3">
              <Avatar name={nameOf(ev.by) || "?"} size="sm" className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{nameOf(ev.by) || "Someone"}</span> {ev.kind === "comment" ? "commented" : "changed the task"}, {when(ev.at)}</p>
                <p className={ev.kind === "comment" ? "mt-0.5 wrap-anywhere whitespace-pre-line" : "mt-0.5 text-sm wrap-anywhere whitespace-pre-line text-muted-foreground"}>{ev.body}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : events.ready ? (
        <p className="mt-3 text-sm text-muted-foreground">Nothing yet. Every change to this task from now on is listed here.</p>
      ) : null}

      {replies ? null : <p className="mt-4 text-sm text-red-700">WhatsApp replies to this task could not be read.</p>}
      {replies?.map((m) => (
        <Card key={m.id} size="sm" className="mt-4">
          <CardContent>
            <p className="wrap-anywhere whitespace-pre-wrap">{m.body}</p>
            <p className="mt-1 text-xs text-muted-foreground">WhatsApp reply from {m.from_name || "a person"}, {when(m.received_at)}</p>
          </CardContent>
        </Card>
      ))}
    </Shell>
  );
}
