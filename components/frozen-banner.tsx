"use client";

import { usePathname } from "next/navigation";
import { frozenLabel, frozenOnPath } from "@/lib/module-freeze";

/** The amber strip on a screen whose module is closed for saving here (NEW_APP_READONLY_MODULES): it opens, it does not save. */
export function FrozenBanner({ tokens }: { tokens: string[] }) {
  const token = frozenOnPath(tokens, usePathname());
  if (!token) return null;
  return (
    <p role="status" className="border-b bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
      {frozenLabel(token)} is still entered in the live dashboard (dashboard.mendeez.com). You can look here, but nothing you save here will be kept.
    </p>
  );
}
