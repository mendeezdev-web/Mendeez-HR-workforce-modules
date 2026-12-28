"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { deleteNoticeAction, saveNoticeAction } from "@/lib/actions/notices";
import { NOTICE_BODY_MAX, NOTICE_TITLE_MAX } from "@/lib/constants";
import type { Notice } from "@/lib/types";

const BLANK = { title: "", body: "", pinned: false, ends_on: "" };
const OFFLINE = "No answer from the server. Reload the page to see if it was saved before trying again.";

/** Add a notice, or change one (`notice`; `onSaved` then reloads the list). `today` is the Pakistan date, the earliest end date. */
export function NoticeForm({ notice, today, onSaved }: { notice?: Notice; today: string; onSaved?: () => void }) {
  const router = useRouter();
  const [values, setValues] = useState(notice ? { title: notice.title, body: notice.body, pinned: notice.pinned, ends_on: notice.ends_on ?? "" } : BLANK);
  const [note, setNote] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [saving, startSaving] = useTransition();
  const key = notice?.id ?? "new";
  const set = (change: Partial<typeof BLANK>) => setValues((v) => ({ ...v, ...change }));

  function save(event: FormEvent) {
    event.preventDefault();
    setNote(null);
    startSaving(async () => {
      const data = new FormData();
      if (notice) data.set("id", notice.id);
      data.set("title", values.title);
      data.set("body", values.body);
      data.set("ends_on", values.ends_on);
      if (values.pinned) data.set("pinned", "yes");
      try {
        const res = await saveNoticeAction(data);
        if (res.error) return setNote({ kind: "error", text: res.error });
      } catch {
        return setNote({ kind: "error", text: OFFLINE });
      }
      if (!notice) {
        setValues(BLANK);
        setNote({ kind: "success", text: "Notice added. It can take a minute to show on the login page." });
      }
      if (onSaved) onSaved();
      else router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <Alert variant="warning">
        <AlertDescription className="text-inherit">
          Anyone who opens the login page can read this, without signing in. Do not write salaries, sales figures or staff names.
        </AlertDescription>
      </Alert>
      <div className="grid gap-1.5">
        <Label htmlFor={`title-${key}`}>Title</Label>
        <Input id={`title-${key}`} required maxLength={NOTICE_TITLE_MAX} autoComplete="off" disabled={saving} value={values.title} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`body-${key}`}>Message</Label>
        <Textarea id={`body-${key}`} required maxLength={NOTICE_BODY_MAX} disabled={saving} value={values.body} onChange={(e) => set({ body: e.target.value })} />
        <p className="text-xs text-muted-foreground">{values.body.length} of {NOTICE_BODY_MAX} characters</p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`ends_on-${key}`}>Last day to show (optional)</Label>
        <Input id={`ends_on-${key}`} type="date" min={today} disabled={saving} value={values.ends_on} onChange={(e) => set({ ends_on: e.target.value })} className="max-w-52" />
      </div>
      <Label>
        <Checkbox checked={values.pinned} disabled={saving} onCheckedChange={(pinned) => set({ pinned })} /> Pin to the top
      </Label>
      {note ? <Alert variant={note.kind}><AlertDescription className="text-inherit">{note.text}</AlertDescription></Alert> : null}
      <div>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : notice ? "Save changes" : "Add notice"}</Button>
      </div>
    </form>
  );
}

/** Edit and Delete on one notice. */
export function NoticeActions({ notice, today }: { notice: Notice; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [deleting, start] = useTransition();
  const [reloading, reload] = useTransition();
  const pending = deleting || reloading;

  // Edit stays off until the list is new, so it cannot open with the old text.
  function saved() {
    setOpen(false);
    reload(() => router.refresh());
  }

  function remove() {
    if (!window.confirm(`Delete the notice "${notice.title}"?`)) return;
    setError("");
    start(async () => {
      try {
        const res = await deleteNoticeAction(notice.id);
        if (res.error) return setError(res.error);
        router.refresh();
      } catch {
        setError("No answer from the server. Reload the page and check the list.");
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger render={<Button size="sm" variant="outline" disabled={pending} />}>Edit</DialogTrigger>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Edit notice</DialogTitle></DialogHeader>
          <NoticeForm notice={notice} today={today} onSaved={saved} />
        </DialogContent>
      </Dialog>
      <Button size="sm" variant="outline" disabled={pending} onClick={remove}>{deleting ? "Deleting…" : "Delete"}</Button>
      {error ? <p role="alert" className="w-full text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
