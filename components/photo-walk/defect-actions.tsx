"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Defect } from "@/lib/records/photo-defects";

type Result = { ok: true; defect: Defect } | { ok: false; error: string };

// The categories the server accepts for a defect (lib/records/photo-defects.ts defectAction).
const CATEGORIES: [string, string][] = [
  ["cleaning", "Cleaning"],
  ["maintenance", "Maintenance"],
  ["it_pos", "POS / internet"],
  ["stock", "Stock"],
  ["staff", "Staff"],
  ["safety", "Safety"],
  ["other", "Other"],
];

// The buttons on one defect. A shop can say it is fixed; the next picture decides. Head office closes, reopens and
// sets the category. The server checks all of this again; the buttons only show what the user may do.
export function DefectActions({
  id,
  status,
  category,
  headOffice,
  run,
}: {
  id: string;
  status: string;
  category: string;
  headOffice: boolean;
  run: (id: string, action: "fixed" | "close" | "reopen" | "category", note: string, category: string) => Promise<Result>;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  function go(action: "fixed" | "close" | "reopen" | "category", value = "") {
    start(async () => {
      const result = await run(id, action, "", value);
      if (result.ok) {
        setMessage(
          action === "fixed" ? "Marked fixed." : action === "close" ? "Closed." : action === "reopen" ? "Reopened." : "Category saved.",
        );
        router.refresh();
      } else {
        setMessage(result.error);
      }
    });
  }

  const canFix = status === "open";
  const canClose = headOffice && status !== "closed";
  const canReopen = headOffice && status === "closed";
  const canCategorise = headOffice;
  if (!canFix && !canClose && !canReopen && !canCategorise) return <span className="text-sm text-muted-foreground">{message}</span>;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canFix ? <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => go("fixed")}>Fixed</Button> : null}
      {canClose ? <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => go("close")}>Close</Button> : null}
      {canReopen ? <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => go("reopen")}>Reopen</Button> : null}
      {canCategorise ? (
        <select
          aria-label="Defect category"
          className="rounded-md border bg-background px-2 py-1 text-sm"
          value={category}
          disabled={pending}
          onChange={(e) => go("category", e.target.value)}
        >
          {!CATEGORIES.some(([v]) => v === category) ? <option value={category}>{category || "No category"}</option> : null}
          {CATEGORIES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      ) : null}
      {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
    </div>
  );
}
