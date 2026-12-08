"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { refreshFeeds } from "@/lib/actions/refresh";

/** A long rebuild (production, purchase orders) is joined again this many times, about 45 s each, before giving up. */
const MAX_ROUNDS = 8;

const NOTE: Record<string, string> = {
  recent: "Already up to date",
  failed: "Could not reach GTech, showing the last numbers",
  none: "Nothing to refresh on this page",
};

/**
 * "Numbers from 14:32  [Refresh]" in the page header. The numbers stay on screen while the feeds are rebuilt; the
 * page reloads when they are in. Many presses, from one person or many, start one rebuild (see rebuildNow).
 */
export function RefreshButton({ keys, builtAt }: { keys: string[]; builtAt: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");

  function press() {
    setNote("");
    startTransition(async () => {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        let result;
        try {
          result = await refreshFeeds(keys);
        } catch {
          setNote(NOTE.failed);
          return;
        }
        if (result.status === "running") {
          setNote("Still updating, this report takes a few minutes…");
          continue;
        }
        if (result.status === "done") {
          setNote("");
          router.refresh();
        } else {
          setNote(NOTE[result.status] || "");
        }
        return;
      }
      setNote("Still updating. The new numbers will show on your next visit.");
    });
  }

  return (
    <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
      <span aria-live="polite">{note || (builtAt ? `Numbers from ${builtAt}` : "")}</span>
      <Button variant="outline" size="sm" onClick={press} disabled={pending} title="Read the latest numbers from GTech">
        {pending ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
        {pending ? "Updating" : "Refresh"}
      </Button>
    </div>
  );
}
