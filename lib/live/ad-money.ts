// The one exchange rate for ad spend. Every ad account says its own currency; this turns it into rupees at the market
// rate the card pages use (lib/api/fx.ts), or refuses. There is no typed-in stand-in rate: a dollar figure that cannot be
// converted is left out and named, never added to rupees. Server-only.
//
// The rate is today's, also for older days, so a past month in dollars moves a little as the rate moves.
import { usdRates } from "@/lib/api/fx";

export type RupeeRate = { rate: number; converted: boolean; day: string };

/** Rupees for one unit of `currency`. Throws a plain sentence when the currency is not known or has no rate. */
export async function rupeeRate(currency: string | null | undefined): Promise<RupeeRate> {
  const code = String(currency || "").trim().toUpperCase();
  if (code === "PKR") return { rate: 1, converted: false, day: "" };
  if (!code) throw new Error("the account did not say its currency, so its figures were not added");
  if (code !== "USD" && code !== "AED") throw new Error(`the account is in ${code}, which has no exchange rate here, so its figures were not added`);
  const fx = await usdRates();
  if (!fx.pkr) throw new Error(`the account is in ${code} and today's exchange rate could not be read, so its figures were not added`);
  return { rate: code === "USD" ? fx.pkr : fx.pkr / fx.aed, converted: true, day: fx.day };
}
