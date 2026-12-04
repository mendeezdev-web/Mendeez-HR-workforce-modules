"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WalkResult } from "@/lib/actions/photo-walk";

// Skips one station with a reason. The server decides whether the reason is enough.
export function SkipForm({
  station,
  label,
  run,
}: {
  station: string;
  label: string;
  run: (station: string, reason: string) => Promise<WalkResult>;
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  function go() {
    start(async () => {
      const result = await run(station, reason);
      if (result.ok) {
        setMessage("Skipped.");
        router.refresh();
      } else {
        setMessage(result.error);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        aria-label={"Why skip " + label}
        placeholder="Why it cannot be photographed"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        className="w-64"
      />
      <Button type="button" variant="outline" onClick={go} disabled={pending}>Skip</Button>
      {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
    </div>
  );
}
