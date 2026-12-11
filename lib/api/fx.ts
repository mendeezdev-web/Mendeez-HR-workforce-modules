// Market exchange rates for one US dollar, for the currency switch on the card balance cards. From the free
// open.er-api.com feed (updated once a day; its terms ask for the "Rates by Exchange Rate API" credit shown beside the
// switch). Kept 6 hours. Nothing about us is sent: it is a plain GET.
//
// The dirham is pegged to the dollar at 3.6725, so that figure stands in when the feed cannot be read. There is no
// stand-in for the rupee: without the feed the rupee rate is null and the page says so.

import { cached } from "@/lib/services/cache";

export const AED_PER_USD_PEG = 3.6725;

export type FxRates = { pkr: number | null; aed: number; day: string; live: boolean };

async function readFx(): Promise<FxRates> {
  const res = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!res.ok) throw new Error(`fx ${res.status}`);
  const j = (await res.json()) as { result?: string; rates?: Record<string, number>; time_last_update_unix?: number };
  const pkr = Number(j.rates?.PKR);
  const aed = Number(j.rates?.AED);
  if (j.result !== "success" || !(pkr > 50 && pkr < 2000)) throw new Error("fx: no rupee rate");
  return {
    pkr,
    aed: aed > 3 && aed < 4 ? aed : AED_PER_USD_PEG,
    day: j.time_last_update_unix ? new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10) : "",
    live: true,
  };
}

/** Rupees and dirhams per US dollar. Never throws: when the feed cannot be read, pkr is null and aed is the peg. */
export async function usdRates(): Promise<FxRates> {
  try {
    return await cached("fx:usd", 6 * 3600, readFx, { staleSeconds: 3 * 24 * 3600 });
  } catch {
    return { pkr: null, aed: AED_PER_USD_PEG, day: "", live: false };
  }
}
