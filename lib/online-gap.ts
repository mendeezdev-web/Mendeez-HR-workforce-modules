// GTech is missing most online (e-commerce) orders from October 2025 to March 2026. Business rule: any figure
// that leans on online sales in those months must say they are missing. Never estimate or fill them in.

export const ONLINE_GAP = {
  from: "2025-10-01",
  /** First day after the gap. */
  until: "2026-04-01",
  label: "October 2025 to March 2026",
} as const;

/** True when the window [from, from + days) touches the gap. `from` is a yyyy-mm-dd date. */
export function windowTouchesOnlineGap(from: string, days: number): boolean {
  const start = Date.parse(`${from}T00:00:00Z`);
  if (!Number.isFinite(start)) return false;
  const end = start + days * 86400000;
  return start < Date.parse(`${ONLINE_GAP.until}T00:00:00Z`) && end > Date.parse(`${ONLINE_GAP.from}T00:00:00Z`);
}
