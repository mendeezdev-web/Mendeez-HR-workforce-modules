"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveWhatsAppSettings } from "@/lib/actions/whatsapp";

type Field = { name: string; label: string; value: string };

/** Quiet hours, who gets each message type, and people's numbers. What was typed stays when a line is refused. */
export function WhatsAppSettings({ quiet, lists, people }: { quiet: { from: string; to: string } | null; lists: Field[]; people: string }) {
  const router = useRouter();
  const [note, setNote] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [saving, start] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setNote(null);
    start(async () => {
      try {
        const res = await saveWhatsAppSettings(data);
        if (res.error) return setNote({ kind: "error", text: res.error });
      } catch {
        return setNote({ kind: "error", text: "No answer from the server. Reload the page to see if it was saved." });
      }
      setNote({ kind: "success", text: "Saved." });
      router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <Label htmlFor="quiet_from">Quiet hours from</Label>
          <Input id="quiet_from" name="quiet_from" type="time" defaultValue={quiet?.from ?? ""} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="quiet_to">until</Label>
          <Input id="quiet_to" name="quiet_to" type="time" defaultValue={quiet?.to ?? ""} />
        </div>
        <p className="text-xs text-muted-foreground">Pakistan time. Messages wait until quiet hours end. For no quiet hours, put the same time in both.</p>
      </div>
      <p className="text-xs text-muted-foreground">Who gets each type: one on a line, &ldquo;Name, 0300 1234567&rdquo; or &ldquo;Group: name of the group&rdquo;.</p>
      {lists.map((f) => (
        <div key={f.name} className="grid gap-1">
          <Label htmlFor={f.name}>{f.label}</Label>
          <Textarea id={f.name} name={f.name} rows={2} defaultValue={f.value} />
        </div>
      ))}
      <div className="grid gap-1">
        <Label htmlFor="people">People&apos;s numbers, for questions and chase messages</Label>
        <Textarea id="people" name="people" rows={4} defaultValue={people} />
        <p className="text-xs text-muted-foreground">One on a line: &ldquo;login email, 0300 1234567&rdquo;.</p>
      </div>
      {note ? <Alert variant={note.kind}><AlertDescription className="text-inherit">{note.text}</AlertDescription></Alert> : null}
      <div>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save settings"}</Button>
      </div>
    </form>
  );
}
