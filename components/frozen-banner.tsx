"use client";

import { usePathname } from "next/navigation";
import { frozenLabel, frozenOnPath } from "@/lib/module-freeze";
import { Alert, AlertDescription } from "@/components/ui/alert";

/** The amber strip on a screen whose module is closed for saving here (NEW_APP_READONLY_MODULES): it opens, it does not save. */
export function FrozenBanner({ tokens }: { tokens: string[] }) {
  const token = frozenOnPath(tokens, usePathname());
  if (!token) return null;
  return (
    <Alert variant="warning" role="status" className="rounded-none border-0 border-b px-4 py-2 dark:bg-amber-950 dark:text-amber-100">
      <AlertDescription className="text-inherit">
        {frozenLabel(token)} is still entered in the live dashboard (dashboard.mendeez.com). You can look here, but nothing you save here will be kept.
      </AlertDescription>
    </Alert>
  );
}
