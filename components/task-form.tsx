import { TASK_PRIORITIES, TASK_PRIORITY_LABEL, TASK_STATUSES, TASK_STATUS_LABEL, TEAMS } from "@/lib/constants";
import type { Task } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { PeoplePicker } from "@/components/workforce/people-picker";
import { cn } from "cn";

type Person = { email: string; name: string };

const Field = ({ text, children, className }: { text: string; children: React.ReactNode; className?: string }) => (
  <Label className={cn("grid content-start gap-1 leading-normal font-normal", className)}>
    <span className="text-muted-foreground">{text}</span>
    {children}
  </Label>
);

/** The fields of a task, for the "New task" form and the edit screen (the caller supplies the form tag and the buttons). */
export function TaskFields({ people, task, me }: { people: Person[]; task?: Task; me: string }) {
  const owner = (task?.owner || me).toLowerCase();
  const known = people.some((p) => p.email === owner);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field text="Title" className="sm:col-span-2">
        <Input name="title" required maxLength={200} defaultValue={task?.title} placeholder="What needs doing?" />
      </Field>
      <Field text="Description (optional)" className="sm:col-span-2">
        <Textarea name="description" defaultValue={task?.description} placeholder="Details, context, links..." rows={3} className="field-sizing-fixed" />
      </Field>
      <Field text="Assigned to">
        <NativeSelect name="owner" defaultValue={owner} className="w-full">
          {known ? null : <NativeSelectOption value={owner}>{owner || "Nobody"}</NativeSelectOption>}
          {people.map((p) => (
            <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      {/* a div, not a label: the picker has its own buttons, and a label would send every click to the first of them */}
      <div className="grid content-start gap-1">
        <span className="text-sm text-muted-foreground">Also on this task (optional)</span>
        <PeoplePicker name="assignees" ariaLabel="Other people on this task" placeholder="Only the person above" max={12} defaultValue={task?.assignees || []} options={people.map((p) => ({ value: p.email, label: p.name || p.email }))} />
      </div>
      <Field text="Department">
        <NativeSelect name="team" defaultValue={task?.team || "general"} className="w-full">
          {TEAMS.map((t) => (
            <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field text="Priority">
        <NativeSelect name="priority" defaultValue={task?.priority || "medium"} className="w-full">
          {TASK_PRIORITIES.map((p) => (
            <NativeSelectOption key={p} value={p}>{TASK_PRIORITY_LABEL[p]}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field text="Due date">
        <Input name="due" type="date" defaultValue={task?.due} />
      </Field>
      <Field text="Status">
        <NativeSelect name="status" defaultValue={task?.status || "todo"} className="w-full">
          {TASK_STATUSES.map((s) => (
            <NativeSelectOption key={s} value={s}>{TASK_STATUS_LABEL[s]}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field text="How it should be answered">
        <NativeSelect name="response_type" defaultValue={task?.responseType || "none"} className="w-full">
          <NativeSelectOption value="none">Just do it</NativeSelectOption>
          <NativeSelectOption value="short">Short answer on the screen</NativeSelectOption>
          <NativeSelectOption value="sheet">Fill in a sheet</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field text="Sheet link (if a sheet is wanted)" className="sm:col-span-2">
        <Input name="sheet_url" defaultValue={task?.sheetUrl} placeholder="https://" maxLength={500} />
      </Field>
      <Field text="Notes" className="sm:col-span-2">
        <Textarea name="notes" defaultValue={task?.notes} rows={3} className="field-sizing-fixed" />
      </Field>
    </div>
  );
}
