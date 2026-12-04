"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Defect } from "@/lib/records/photo-defects";

type Result = { ok: true; defect: Defect } | { ok: false; error: string };

// The buttons on one defect. A shop can say it is fixed; the next picture decides. Head office closes or reopens it.
export function DefectActions({
  id,
  status,
  headOffice,
  run,
}: {
  id: string;
  status: string;
  headOffice: boolean;
  run: (id: string, action: "fixed" | "close" | "reopen", note: string, category: string) => Promise<Result>;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  function go(action: "fixed" | "close" | "reopen") {
    start(async () => {
      const result = await run(id, action, "", "");
      if (result.ok) {
        setMessage(action === "fixed" ? "Marked fixed." : action === "close" ? "Closed." : "Reopened.");
        router.refresh();
      } else {
        setMessage(result.error);
      }
    });
  }

  const canFix = status === "open";
  const canClose = headOffice && status !== "closed";
  const canReopen = headOffice && status === "closed";
  if (!canFix && !canClose && !canReopen) return <span className="text-sm text-muted-foreground">{message}</span>;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canFix ? <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => go("fixed")}>Fixed</Button> : null}
      {canClose ? <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => go("close")}>Close</Button> : null}
      {canReopen ? <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => go("reopen")}>Reopen</Button> : null}
      {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
    </div>
  );
}
