"use client";

// The status and reply of one feedback entry (admins). The button says "Saved" while both are what is stored, so the
// card itself shows that a save went through; editing either brings "Save" back.
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

function SaveButton({ saved }: { saved: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || saved} className="h-10 min-w-24 px-5" aria-live="polite">
      {pending ? "Saving…" : saved ? <><Check /> Saved</> : "Save"}
    </Button>
  );
}

export function FeedbackAnswer({ statuses, status, reply, answered }: { statuses: readonly { key: string; label: string }[]; status: string; reply: string; answered: boolean }) {
  const [nextStatus, setStatus] = useState(status);
  const [nextReply, setReply] = useState(reply);
  // A line break comes back from a form as \r\n and is stored that way.
  const same = nextStatus === status && nextReply.replace(/\r/g, "") === reply.replace(/\r/g, "");
  return (
    <>
      <NativeSelect name="status" value={nextStatus} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="h-10 w-full">
        {statuses.map((s) => <NativeSelectOption key={s.key} value={s.key}>{s.label}</NativeSelectOption>)}
      </NativeSelect>
      <Textarea name="reply" value={nextReply} onChange={(e) => setReply(e.target.value)} maxLength={1000} rows={2} placeholder="Reply (the sender sees it)" className="bg-background" />
      <SaveButton saved={same && answered} />
    </>
  );
}
