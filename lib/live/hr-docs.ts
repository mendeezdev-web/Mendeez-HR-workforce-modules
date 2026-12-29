// The app_config documents behind HR people: policy, per-person HR files, leave (a document per year), pay items (a
// document per payroll cycle), repeating pay items and loans, attendance marks (a document per month).
// Reads are cached for a minute (readAppConfig); every change reads the row fresh and saves only if nobody saved in
// between, retrying twice (the same pattern as lib/live/hr-leavers.ts). Server-only.
import {
  DEFAULT_HR_POLICY,
  HR_FILES_KEY,
  HR_POLICY_KEY,
  HR_RECURRING_KEY,
  hrAttKey,
  hrLeaveKey,
  hrPayKey,
} from "@/lib/constants";
import type { HrAttDoc, HrFile, HrLeaveDoc, HrPayDoc, HrPolicy, HrRecurringDoc } from "@/lib/types";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";

/** Stored values may predate a field: fill each missing one from the default so a page never reads undefined. */
export function withPolicyDefaults(p: Partial<HrPolicy> | null): HrPolicy {
  const d = DEFAULT_HR_POLICY;
  if (!p) return d;
  return {
    ...d,
    ...p,
    leave_types: Array.isArray(p.leave_types) && p.leave_types.length ? p.leave_types : d.leave_types,
    holidays: Array.isArray(p.holidays) ? p.holidays : d.holidays,
    week_off: Array.isArray(p.week_off) ? p.week_off : d.week_off,
    pay_cut: { ...d.pay_cut, ...(p.pay_cut || {}) },
  };
}

export async function getPolicy(): Promise<HrPolicy> {
  return withPolicyDefaults(await readAppConfig<HrPolicy>(HR_POLICY_KEY));
}

export async function getLeaveDoc(year: number | string, opts?: { fresh?: boolean }): Promise<HrLeaveDoc> {
  const d = await readAppConfig<HrLeaveDoc>(hrLeaveKey(year), opts);
  return { requests: d?.requests || [], grants: d?.grants || [] };
}

export async function getPayDoc(period: string, opts?: { fresh?: boolean }): Promise<HrPayDoc> {
  const d = await readAppConfig<HrPayDoc>(hrPayKey(period), opts);
  return { items: d?.items || [] };
}

export async function getAttDoc(month: string): Promise<HrAttDoc> {
  const d = await readAppConfig<HrAttDoc>(hrAttKey(month));
  return { marks: d?.marks && typeof d.marks === "object" ? d.marks : {} };
}

export async function getRecurring(opts?: { fresh?: boolean }): Promise<HrRecurringDoc> {
  const d = await readAppConfig<HrRecurringDoc>(HR_RECURRING_KEY, opts);
  return { items: d?.items || [], loans: d?.loans || [] };
}

export async function getFiles(): Promise<Record<string, HrFile>> {
  return (await readAppConfig<Record<string, HrFile>>(HR_FILES_KEY)) || {};
}

/**
 * Changes one document from a fresh read. `edit` gets a copy and returns the new value, or a string to refuse (the
 * string is thrown as the error message, so callers can show it). Throws "busy" when two saves kept colliding.
 */
export async function changeDoc<T>(key: string, empty: T, edit: (doc: T) => T | string, by: string): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readAppConfigRow<T>(key);
    const current = row?.value ? (JSON.parse(JSON.stringify(row.value)) as T) : (JSON.parse(JSON.stringify(empty)) as T);
    const next = edit(current);
    if (typeof next === "string") throw new Error(next);
    if (await writeAppConfigIf(key, next, by, row?.updated_at ?? null)) return next;
  }
  throw new Error("busy");
}
