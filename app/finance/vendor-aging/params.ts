import { OPENING_DATE } from "@/lib/vendor-aging";
import { pktToday } from "@/lib/services/dates";

/** The as-of date and vendor asked for. A date outside what the books can answer becomes today. */
export function agingParams(asOf: string | null | undefined, vendor: string | null | undefined) {
  const today = pktToday();
  const ok = !!asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) && asOf > OPENING_DATE && asOf <= today;
  return { asOf: ok ? asOf : today, today, vendor: (vendor || "").trim() };
}
