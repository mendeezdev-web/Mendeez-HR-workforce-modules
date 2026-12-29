import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { TaskFields } from "@/components/task-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveTask } from "@/lib/actions/tasks";
import { directory, person, requireModule } from "@/lib/access";
import { editsTask, seesTask } from "@/lib/task-access";
import { getTask } from "@/lib/records/tasks";
import { repliesAbout } from "@/lib/whatsapp/replies";

export const dynamic = "force-dynamic";

const when = (iso: string) => (iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const nameOf = (email: string) => (email ? person(email)?.name || email : "");

export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string }> }) {
  const email = await requireModule("tasks");
  const { id } = await params;
  const q = await searchParams;
  const task = await getTask(decodeURIComponent(id));
  if (!task || !seesTask(email, task)) notFound();
  const mayEdit = editsTask(email, task);
  const replies = await repliesAbout("task", task.id);
  const people = directory().filter((p) => p.active && !p.shop).map((p) => ({ email: p.email, name: p.name }));
  const lines = [
    task.createdBy || task.assignedBy ? `Given by ${nameOf(task.createdBy || task.assignedBy)} on ${when(task.at)}` : `Made on ${when(task.at)}`,
    task.updatedAt ? `Last changed ${when(task.updatedAt)}${task.updatedBy ? ` by ${nameOf(task.updatedBy)}` : ""}` : "",
    task.completedAt ? `Done on ${when(task.completedAt)}` : "",
    task.answeredAt ? `Answered ${when(task.answeredAt)}${task.answeredBy ? ` by ${nameOf(task.answeredBy)}` : ""}` : "",
  ].filter(Boolean);

  return (
    <Shell title={`Task: ${task.title.slice(0, 60)}`} email={email}>
      <Link href="/tasks" className="text-sm underline underline-offset-4">Back to tasks</Link>
      {q.e ? (
        <Alert variant="destructive" className="mt-4 rounded-xl p-4">
          <AlertDescription className="text-inherit">That was not saved. It needs a title and a person it is assigned to.</AlertDescription>
        </Alert>
      ) : null}
      <form action={saveTask} className="mt-4">
        <Card className="text-base">
          <CardContent className="grid gap-3">
            <input type="hidden" name="id" value={task.id} />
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
            {mayEdit ? <Button className="w-fit" type="submit">Save task</Button> : <p className="text-sm text-muted-foreground">Only the person who gave this task, or the person it is assigned to, can change it.</p>}
          </CardContent>
        </Card>
      </form>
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
