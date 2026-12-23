"use client";

import { DEFECT_ACTIONS_CATEGORIES } from "@/lib/constants";
import type { DefectActionsResult } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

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
  run: (id: string, action: "fixed" | "close" | "reopen" | "category", note: string, category: string) => Promise<DefectActionsResult>;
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
        <NativeSelect
          size="sm"
          aria-label="Defect category"
          value={category}
          disabled={pending}
          onChange={(e) => go("category", e.target.value)}
        >
          {!DEFECT_ACTIONS_CATEGORIES.some(([v]) => v === category) ? <NativeSelectOption value={category}>{category || "No category"}</NativeSelectOption> : null}
          {DEFECT_ACTIONS_CATEGORIES.map(([v, t]) => <NativeSelectOption key={v} value={v}>{t}</NativeSelectOption>)}
        </NativeSelect>
      ) : null}
      {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
    </div>
  );
}
