"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WalkResult } from "@/lib/actions/photo-walk";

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
      <select
        aria-label="Visit category"
        className="rounded-md border bg-background px-2 py-1.5"
        value={category}
        onChange={(e) => setCategory(e.target.value)}
      >
        <option value="nothing">Nothing to report</option>
        <option value="maintenance">Maintenance</option>
        <option value="it_pos">POS / internet</option>
        <option value="stock">Stock</option>
        <option value="staff">Staff</option>
        <option value="other">Other</option>
      </select>
      <Input aria-label="Visit note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="w-72" />
      <Button type="button" onClick={go} disabled={pending}>{pending ? "Finishing…" : "Finish visit"}</Button>
      {message ? <span className="text-muted-foreground">{message}</span> : null}
    </div>
  );
}
