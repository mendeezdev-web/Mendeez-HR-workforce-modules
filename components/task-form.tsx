import { TASK_STATUSES, TEAMS } from "@/lib/constants";
import type { Task } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

type Person = { email: string; name: string };

const Label = ({ text, children, className }: { text: string; children: React.ReactNode; className?: string }) => (
  <label className={`grid gap-1 text-sm ${className || ""}`}>
    <span className="text-muted-foreground">{text}</span>
    {children}
  </label>
);

/** The fields of a task, for the "New task" form and the edit screen (the caller supplies the form tag and the buttons). */
export function TaskFields({ people, task, me }: { people: Person[]; task?: Task; me: string }) {
  const owner = (task?.owner || me).toLowerCase();
  const known = people.some((p) => p.email === owner);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Label text="Title" className="sm:col-span-2">
        <Input name="title" required maxLength={200} defaultValue={task?.title} placeholder="What needs doing?" />
      </Label>
      <Label text="Description (optional)" className="sm:col-span-2">
        <Textarea name="description" defaultValue={task?.description} placeholder="Details, context, links..." rows={3} />
      </Label>
      <Label text="Assigned to">
        <NativeSelect name="owner" defaultValue={owner} className="w-full">
          {known ? null : <NativeSelectOption value={owner}>{owner || "Nobody"}</NativeSelectOption>}
          {people.map((p) => (
            <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Label>
      <Label text="Department">
        <NativeSelect name="team" defaultValue={task?.team || "general"} className="w-full">
          {TEAMS.map((t) => (
            <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Label>
      <Label text="Priority">
        <NativeSelect name="priority" defaultValue={task?.priority || "medium"} className="w-full">
          {["low", "medium", "high"].map((p) => (
            <NativeSelectOption key={p} value={p}>{p}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Label>
      <Label text="Due date">
        <Input name="due" type="date" defaultValue={task?.due} />
      </Label>
      <Label text="Status">
        <NativeSelect name="status" defaultValue={task?.status || "todo"} className="w-full">
          {TASK_STATUSES.map((s) => (
            <NativeSelectOption key={s} value={s}>{s}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Label>
      <Label text="How it should be answered">
        <NativeSelect name="response_type" defaultValue={task?.responseType || "none"} className="w-full">
          <NativeSelectOption value="none">Just do it</NativeSelectOption>
          <NativeSelectOption value="short">Short answer on the screen</NativeSelectOption>
          <NativeSelectOption value="sheet">Fill in a sheet</NativeSelectOption>
        </NativeSelect>
      </Label>
      <Label text="Sheet link (if a sheet is wanted)" className="sm:col-span-2">
        <Input name="sheet_url" defaultValue={task?.sheetUrl} placeholder="https://" maxLength={500} />
      </Label>
      <Label text="Notes" className="sm:col-span-2">
        <Textarea name="notes" defaultValue={task?.notes} rows={3} />
      </Label>
    </div>
  );
}
