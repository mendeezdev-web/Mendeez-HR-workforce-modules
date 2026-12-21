import { DELAY_DAYS_KARACHI, DELAY_DAYS_OTHER } from "@/lib/constants";
import type { CourierShip } from "@/lib/types";

export const isKarachi = (city: string | undefined) => /karachi/i.test(city ?? "");

/** Days a parcel may stay with the courier before it is flagged: Karachi 5, every other city 6 (also when the city is not known). */
export const delayLimit = (city: string | undefined) => (isKarachi(city) ? DELAY_DAYS_KARACHI : DELAY_DAYS_OTHER);

/** Still with the courier (on the road, or past 30 days and missing) for more days than its city allows. Days run from the GTech dispatch date. */
export function isDelayed(s: Pick<CourierShip, "state" | "days" | "city">) {
  return (s.state === "in_transit" || s.state === "missing") && s.days > delayLimit(s.city);
}
