"use client";

import type { WalkResult } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

// Head office's OK / not OK on one accepted picture of the visit.
export function ReviewPicture({
  station,
  label,
  review,
  run,
}: {
  station: string;
  label: string;
  review: { ok: boolean; note: string } | null;
  run: (station: string, ok: boolean, note: string) => Promise<WalkResult>;
}) {
  const router = useRouter();
  const [note, setNote] = useState(review?.note || "");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  function go(ok: boolean) {
    start(async () => {
      const result = await run(station, ok, note);
      if (result.ok) {
        setMessage(ok ? "Marked OK." : "Marked not OK.");
        router.refresh();
      } else {
        setMessage(result.error);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant={review?.ok === true ? "default" : "outline"} disabled={pending} onClick={() => go(true)}>OK</Button>
      <Button type="button" size="sm" variant={review?.ok === false ? "default" : "outline"} disabled={pending} onClick={() => go(false)}>Not OK</Button>
      <Input aria-label={`Review note for ${label}`} placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} className="w-64" />
      {pending ? <LoaderCircle className="size-4 animate-spin text-muted-foreground" role="status" aria-label="Saving" /> : null}
      {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
    </div>
  );
}

// Finishes the visit. The server refuses while the form is unsaved, a station is open, or open complaints are unreviewed.
export function FinishVisit({
  run,
}: {
  run: (category: string, note: string) => Promise<WalkResult>;
}) {
  const router = useRouter();
  const [category, setCategory] = useState("nothing");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  function go() {
    start(async () => {
      const result = await run(category, note);
      if (result.ok) {
        setMessage("Visit finished.");
        router.refresh();
      } else {
        setMessage(result.error);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <NativeSelect
        aria-label="Visit category"
        value={category}
        onChange={(e) => setCategory(e.target.value)}
      >
        <NativeSelectOption value="nothing">Nothing to report</NativeSelectOption>
        <NativeSelectOption value="maintenance">Maintenance</NativeSelectOption>
        <NativeSelectOption value="it_pos">POS / internet</NativeSelectOption>
        <NativeSelectOption value="stock">Stock</NativeSelectOption>
        <NativeSelectOption value="staff">Staff</NativeSelectOption>
        <NativeSelectOption value="other">Other</NativeSelectOption>
      </NativeSelect>
      <Input aria-label="Visit note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="w-72" />
      <Button type="button" onClick={go} disabled={pending}>
        {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
        {pending ? "Finishing…" : "Finish visit"}
      </Button>
      {message ? <span className="text-muted-foreground">{message}</span> : null}
    </div>
  );
}
