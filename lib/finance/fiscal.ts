// The financial year runs July to June (the audited accounts say so). A month "2026-12" is in FY 2026-27. Pure.

export function fyOf(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const start = m >= 7 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** The twelve months of a year ("2026-27" → 2026-07 … 2027-06). */
export function fyMonths(fy: string): string[] {
  const start = Number(fy.slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((6 + i) % 12) + 1;
    return `${m >= 7 ? start : start + 1}-${String(m).padStart(2, "0")}`;
  });
}

export const isFy = (v: string | undefined): v is string => !!v && /^\d{4}-\d{2}$/.test(v) && Number(v.slice(5)) === (Number(v.slice(0, 4)) + 1) % 100;

/** Months already finished (before `current`), oldest first, for one year. */
export const closedMonths = (fy: string, current: string) => fyMonths(fy).filter((m) => m < current);

/** The last `n` finished months before `current`, newest first, for the month picker. */
export function lastClosed(current: string, n: number): string[] {
  const out: string[] = [];
  let y = Number(current.slice(0, 4));
  let m = Number(current.slice(5, 7));
  for (let i = 0; i < n; i++) {
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
    out.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return out;
}
