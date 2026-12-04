"use server";

// Petty cash book actions, ported from the old app (finance-dashboard/api/petty/save.js).
//  - set the float, record a top-up, post a correction: Finance only (anyone with the finance screen)
//  - record an expense: Finance, or the shop's own login for its own shop
// Every action re-checks who is signed in and which shop it may touch. The browser's choice of shop is never trusted
// for a shop login: that login always gets its own shop.
import { redirect } from "next/navigation";
import { canOpen, person, requireModule, shopLock } from "@/lib/access";
import {
  balanceOf,
  correctionProblem,
  expenseProblem,
  needsTopupRequest,
  parseWhole,
  topupProblem,
} from "@/lib/petty-cash-rules";
import {
  appendPettyEntry,
  listPettyEntries,
  readPettyConfig,
  removePettyEntry,
  savePettyConfig,
  triggerSettings,
  type PettyConfig,
  type PettyStore,
} from "@/lib/records/petty-cash";
import { listApprovals, raiseApproval } from "@/lib/records/approvals";
import { SHOPS, shopByCode } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";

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

/** Asks Finance for a top-up when the expense takes the box under the trigger. Best effort: the expense is already saved. */
async function askForTopup(shop: (typeof SHOPS)[number], store: PettyStore, balanceAfter: number, config: PettyConfig) {
  const { triggerPct, reminderHours } = triggerSettings(config);
  const float = Number(store.float_pkr) || 0;
  const now = new Date();
  if (!needsTopupRequest({ balanceAfter, float, triggerPct, reminderHours, lastRequestedAt: store.last_topup_request_at ?? null, now })) return;
  try {
    const title = `Petty cash top-up — ${shop.name}`;
    const pending = (await listApprovals()).some((a) => a.type === "petty" && a.status === "pending" && a.title === title);
    if (!pending) {
      await raiseApproval({
        type: "petty",
        title,
        amount: String(Math.max(0, float - balanceAfter)),
        note: `Balance ${balanceAfter} fell below ${triggerPct}% of the ${float} float.`,
        by: "petty-auto",
      });
    }
    const fresh = await readPettyConfig(true);
    storeOf(fresh, shop).last_topup_request_at = now.toISOString();
    await savePettyConfig(fresh, "petty-auto");
  } catch (e) {
    console.warn("[petty] top-up request not raised:", e instanceof Error ? e.message : "unknown error");
  }
}

/** An expense from the petty box. Refused with no float or when it is more than the balance. */
export async function addPettyExpense(formData: FormData) {
  const { email, shop } = await who(formData, false);
  const amount = parseWhole(text(formData.get("amount"), 12)) ?? 0;
  const description = text(formData.get("description"), 120);
  const invoice = text(formData.get("invoice"), 60);
  let flag = "saved";
  try {
    const config = await readPettyConfig(true);
    const store = storeOf(config, shop);
    const float = Number(store.float_pkr) || 0;
    const before = balanceOf(await listPettyEntries(shop.code));
    const problem = expenseProblem({ amount, description, float, balance: before });
    if (problem) {
      flag = problem;
    } else {
      const entry = await appendPettyEntry(
        shop.code,
        {
          type: "expense",
          amount_pkr: amount,
          delta_pkr: -amount,
          description,
          invoice_no: invoice,
          at: new Date().toISOString(),
          by: email,
          by_name: person(email)?.name || email.split("@")[0],
        },
        email,
        pktToday(),
      );
      const balanceAfter = balanceOf(await listPettyEntries(shop.code));
      if (balanceAfter < 0) {
        // Another expense used the cash at the same moment. Take this one back out; nothing else is changed.
        await removePettyEntry(shop.code, entry.id);
        flag = "deleted";
      } else {
        await askForTopup(shop, store, balanceAfter, config);
      }
    }
  } catch (e) {
    console.warn("[petty] expense not saved:", e instanceof Error ? e.message : "unknown error");
    flag = "2";
  }
  back(email, shop.code, flag);
}

/** Cash physically issued from the till into the petty box. Clears the top-up reminder. Finance only. */
export async function addPettyTopup(formData: FormData) {
  const { email, shop } = await who(formData, true);
  const amount = parseWhole(text(formData.get("amount"), 12));
  const description = text(formData.get("description"), 120) || "Cash issued from till";
  let flag = topupProblem(amount) ?? "saved";
  if (flag === "saved") {
    try {
      await appendPettyEntry(
        shop.code,
        { type: "topup", amount_pkr: amount!, delta_pkr: amount!, description, invoice_no: "", at: new Date().toISOString(), by: email, by_name: person(email)?.name || email.split("@")[0] },
        email,
        pktToday(),
      );
      const config = await readPettyConfig(true);
      storeOf(config, shop).last_topup_request_at = null;
      await savePettyConfig(config, email);
    } catch (e) {
      console.warn("[petty] top-up not saved:", e instanceof Error ? e.message : "unknown error");
      flag = "2";
    }
  }
  back(email, shop.code, flag);
}

/** A signed fix for a mistake. Entries are never edited, so every correction needs a reason. Finance only. */
export async function addPettyCorrection(formData: FormData) {
  const { email, shop } = await who(formData, true);
  const delta = parseWhole(text(formData.get("delta"), 12), { signed: true });
  const description = text(formData.get("description"), 120);
  let flag = correctionProblem(delta, description) ?? "saved";
  if (flag === "saved") {
    try {
      await appendPettyEntry(
        shop.code,
        { type: "correction", amount_pkr: Math.abs(delta!), delta_pkr: delta!, description, invoice_no: "", at: new Date().toISOString(), by: email, by_name: person(email)?.name || email.split("@")[0] },
        email,
        pktToday(),
      );
    } catch (e) {
      console.warn("[petty] correction not saved:", e instanceof Error ? e.message : "unknown error");
      flag = "2";
    }
  }
  back(email, shop.code, flag);
}

/** Sets the standard float for a shop (the 30% low-balance reference). Creates no money entry. Finance only. */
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
