// Marketing spend ledger types and the source notes for the Marketing files.
// Nothing here reads the legacy snapshot files in data/marketing/. The spend ledger has no live feed yet,
// so getSpendLedger is gone: the views show "not connected" instead of old numbers.

import { MARKETING_SOURCES } from "@/lib/constants";

// One line for a Marketing tab: what the file is and what would make it live.
export function sourceNote(file: string): string {
  const s = MARKETING_SOURCES.find((x) => x.file === file);
  if (!s) return "";
  return `${s.mode === "authored" ? "Typed in, not live" : "Snapshot, not live"}: needs ${s.needs}.`;
}
