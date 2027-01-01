import type { WfMeeting } from "@/lib/types";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { PeoplePicker } from "@/components/workforce/people-picker";
import { meetingMinutes } from "@/lib/workforce/meetings";
import { cn } from "cn";

const Field = ({ text, children, className }: { text: string; children: React.ReactNode; className?: string }) => (
  <Label className={cn("grid content-start gap-1 leading-normal font-normal", className)}>
    <span className="text-muted-foreground">{text}</span>
    {children}
  </Label>
);

const pkt = (iso: string) => new Date(Date.parse(iso) + 5 * 3_600_000).toISOString();

/** The fields of a meeting, for the schedule form and the edit form (the caller supplies the form tag and the button). */
export function MeetingFields({ people, departments, meeting, me, today }: { people: { email: string; name: string }[]; departments: string[]; meeting?: WfMeeting; me: string; today: string }) {
  const start = meeting ? pkt(meeting.starts_at) : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field text="Title" className="sm:col-span-2 lg:col-span-4">
        <Input name="title" required maxLength={160} defaultValue={meeting?.title} placeholder="What the meeting is about" />
      </Field>
      <Field text="Day">
        <Input name="day" type="date" required defaultValue={start ? start.slice(0, 10) : today} />
      </Field>
      <Field text="Starts at">
        <Input name="time" type="time" required defaultValue={start ? start.slice(11, 16) : "11:00"} />
      </Field>
      <Field text="Length">
        <NativeSelect name="minutes" defaultValue={String(meeting ? meetingMinutes(meeting) : 30)} className="w-full">
          {[...new Set([15, 30, 45, 60, 90, 120, 180, 240, ...(meeting ? [meetingMinutes(meeting)] : [])])].sort((a, b) => a - b).map((m) => (
            <NativeSelectOption key={m} value={m}>{m < 60 ? `${m} minutes` : `${m / 60} ${m === 60 ? "hour" : "hours"}`}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field text="Host">
        <NativeSelect name="host" defaultValue={meeting?.host || me} className="w-full">
          {people.map((p) => <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>)}
        </NativeSelect>
      </Field>
      {/* divs, not labels: each picker has its own buttons, and a label would send every click to the first of them */}
      <div className="grid content-start gap-1 sm:col-span-2">
        <span className="text-sm text-muted-foreground">People invited</span>
        <PeoplePicker name="people" ariaLabel="People invited" defaultValue={meeting?.people || []} options={people.map((p) => ({ value: p.email, label: p.name || p.email }))} />
      </div>
      <div className="grid content-start gap-1 sm:col-span-2">
        <span className="text-sm text-muted-foreground">Whole departments invited</span>
        <PeoplePicker name="teams" ariaLabel="Departments invited" placeholder="None" defaultValue={meeting?.teams || []} options={departments.map((d) => ({ value: d, label: d }))} />
      </div>
      <Field text="Joining link (Google Meet, Zoom, Teams)" className="sm:col-span-2">
        <Input name="link" type="url" maxLength={600} defaultValue={meeting?.link} placeholder="https://" />
      </Field>
      <Field text="Place (optional)" className="sm:col-span-2">
        <Input name="place" maxLength={160} defaultValue={meeting?.place} placeholder="Head office meeting room" />
      </Field>
      <Field text="Agenda" className="sm:col-span-2">
        <Textarea name="agenda" rows={4} maxLength={4000} defaultValue={meeting?.agenda} placeholder="One point a line" className="field-sizing-fixed" />
      </Field>
      <Field text="Description (optional)" className="sm:col-span-2">
        <Textarea name="description" rows={4} maxLength={2000} defaultValue={meeting?.description} className="field-sizing-fixed" />
      </Field>
      <Label className="flex items-start gap-2 leading-normal font-normal sm:col-span-2 lg:col-span-4">
        <Checkbox name="recorded" defaultChecked={meeting?.recorded} className="mt-0.5" />
        <span>This meeting will be recorded. Everyone invited is told so in their alert and on the meeting&apos;s page, and can object to the host before it starts.</span>
      </Label>
    </div>
  );
}
