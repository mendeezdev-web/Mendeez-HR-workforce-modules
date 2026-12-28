"use server";

// Petty cash actions. The petty box is the one in the shop's cash book (app_shop_cash_entries), the same box the Cash page
// shows and the old app's Cash tab kept: it starts at the shop's first count, rises with the petty top-ups taken from sales,
// and falls with each expense and staff till reward. The old app's separate float book (finance-dashboard/api/petty/save.js)
// was never used (every float was 0 and it had no entries), so an expense here does not need a float: the old Cash tab
// never asked for one either. A shop without a float is warned, and the people who may set it can do so on the page.
//  - record an expense: anyone who may see the shop (its own login, its area or regional manager, finance)
//  - set the standard float (the low-balance reference, no money entry): finance, owner, tech master, senior manager,
//    area manager, and a regional manager for the shops of their territory (lib/petty-cash-rules.ts maySetFloat)
// Every action re-checks who is signed in and which shop it may touch. A shop login always gets its own shop.
import { SHOPS } from "@/lib/constants";
import type { PettyConfig, PettyStore } from "@/lib/types";
import { redirect } from "next/navigation";
import { canOpen, person, readOnly, shopLock } from "@/lib/access";
import { canSeeShop } from "@/lib/access-shops";
import { forgetOutletCash } from "@/lib/live/outlet-cash";
import { maySetFloat, parseWhole } from "@/lib/petty-cash-rules";
import { readPettyConfig, savePettyConfig } from "@/lib/records/petty-cash";
import { saveCashEntry } from "@/lib/shop-cash-save";
import { requireUser } from "@/lib/session";
import { shopByCode } from "@/lib/shops";

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

/** Who is acting, and on which shop. Shop logins are always locked to their own shop. */
async function who(formData: FormData, floatOnly: boolean) {
  const email = await requireUser({ module: "outlets", area: "outlets:petty" });
  if (!canOpen(email, "outlets") && !canOpen(email, "finance")) return back("", "forbidden");
  if (readOnly(email)) return back("", "forbidden");
  const locked = shopLock(email);
  const requested = locked || text(formData.get("store"), 20);
  const shop = shopByCode(requested);
  if (!shop || !(await canSeeShop(email, shop.code))) return back(requested, "forbidden");
  if (floatOnly && !maySetFloat(person(email))) return back(shop.code, "forbidden");
  return { email, shop };
}

function back(code: string, flag: string): never {
  const shop = code ? `shop=${encodeURIComponent(code)}&` : "";
  redirect(`/outlets/petty?${shop}e=${flag}`);
}

/** A store row in the petty settings, created with a zero float if the shop has none yet. */
function storeOf(config: PettyConfig, shop: (typeof SHOPS)[number]): PettyStore {
  config.stores[shop.code] ||= { store_name: shop.name, float_pkr: 0, float_set_by: null, float_set_at: null, last_topup_request_at: null };
  return config.stores[shop.code];
}

/** An expense from the petty box, saved in the shop's cash book. */
export async function addPettyExpense(formData: FormData) {
  const { email, shop } = await who(formData, false);
  const flag = await saveCashEntry(formData, email, shop.code, "expense");
  if (flag === "saved") forgetOutletCash();
  back(shop.code, flag);
}

/** Sets the standard float for a shop (the low-balance reference). Creates no money entry. */
export async function setPettyFloat(formData: FormData) {
  const { email, shop } = await who(formData, true);
  const float = parseWhole(text(formData.get("float"), 12));
  let flag = "floatsaved";
  if (float === null || float < 0) {
    flag = "float";
  } else {
    try {
      const config = await readPettyConfig(true);
      const store = storeOf(config, shop);
      store.store_name = shop.name;
      store.float_pkr = float;
      store.float_set_by = email;
      store.float_set_at = new Date().toISOString();
      await savePettyConfig(config, email);
    } catch (e) {
      console.warn("[petty] float not saved:", e instanceof Error ? e.message : "unknown error");
      flag = "2";
    }
  }
  back(shop.code, flag);
}
