"use server";

// Petty cash actions. The petty box is the one in the shop's cash book (app_shop_cash_entries), the same box the Cash page
// shows and the old app's Cash tab kept: it starts at the shop's first count, rises with the petty top-ups taken from sales,
// and falls with each expense and staff till reward. The old app's separate float book (finance-dashboard/api/petty/save.js)
// was never used (every float was 0 and it had no entries), so an expense here no longer needs a float.
//  - record an expense: Finance, or the shop's own login for its own shop
//  - set the float (a reference for the low-balance warning only, no money entry): Finance only
// Every action re-checks who is signed in and which shop it may touch. The browser's choice of shop is never trusted
// for a shop login: that login always gets its own shop.
import { redirect } from "next/navigation";
import { canOpen, requireModule, shopLock } from "@/lib/access";
import { forgetOutletCash } from "@/lib/live/outlet-cash";
import { parseWhole } from "@/lib/petty-cash-rules";
import { readPettyConfig, savePettyConfig, type PettyConfig, type PettyStore } from "@/lib/records/petty-cash";
import { saveCashEntry } from "@/lib/shop-cash-save";
import { SHOPS, shopByCode } from "@/lib/shops";

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

/** Who is acting, and on which shop. Shop logins are always locked to their own shop. */
async function who(formData: FormData, financeOnly: boolean) {
  const email = await requireModule("outlets");
  const finance = canOpen(email, "finance");
  const locked = shopLock(email);
  if (financeOnly && !finance) return back(email, "", "forbidden");
  const requested = finance ? text(formData.get("store"), 20) : locked;
  const shop = shopByCode(requested);
  if (!shop || (!finance && requested !== locked)) return back(email, requested, "forbidden");
  return { email, finance, shop };
}

function back(_email: string, code: string, flag: string): never {
  const shop = code ? `shop=${encodeURIComponent(code)}&` : "";
  redirect(`/outlets/petty?${shop}e=${flag}`);
}

/** A store row in the petty settings, created with a zero float if the shop has none yet. */
function storeOf(config: PettyConfig, shop: (typeof SHOPS)[number]): PettyStore {
  config.stores[shop.code] ||= { store_name: shop.name, float_pkr: 0, float_set_by: null, float_set_at: null, last_topup_request_at: null };
  return config.stores[shop.code];
}

/** An expense from the petty box, saved in the shop's cash book. Shop logins record for their own shop only. */
export async function addPettyExpense(formData: FormData) {
  const { email, shop } = await who(formData, false);
  const flag = await saveCashEntry(formData, email, shop.code, "expense");
  if (flag === "saved") forgetOutletCash();
  back(email, shop.code, flag);
}

/** Sets the standard float for a shop (the low-balance reference). Creates no money entry. Finance only. */
export async function setPettyFloat(formData: FormData) {
  const { email, shop } = await who(formData, true);
  const float = parseWhole(text(formData.get("float"), 12));
  let flag = "saved";
  if (float === null || float < 0) {
    flag = "float";
  } else {
    try {
      const config = await readPettyConfig(true);
      const store = storeOf(config, shop);
      store.float_pkr = float;
      store.float_set_by = email;
      store.float_set_at = new Date().toISOString();
      await savePettyConfig(config, email);
    } catch (e) {
      console.warn("[petty] float not saved:", e instanceof Error ? e.message : "unknown error");
      flag = "2";
    }
  }
  back(email, shop.code, flag);
}
