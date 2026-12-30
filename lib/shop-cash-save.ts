// Saves one entry in a shop's cash book. Shared by the Cash page and the Petty cash page, so both check the same rules.
// Server-only, and deliberately not a "use server" file: only the actions that call it are endpoints.
import { CASH_FINANCE_ROLES, CASH_TYPES, EXPENSE_CATEGORIES, EXPENSE_PHOTO_REQUIRED, MAX_CASH_AMOUNT, REWARD_CATEGORY, SLIP_TYPES } from "@/lib/constants";
import type { CashDoc } from "@/lib/types";
import { person, shopLock } from "@/lib/access";
import { flagsFor } from "@/lib/bill-flags";
import { checkSlip, saveCashSlip } from "@/lib/records/cash-slips";
import { getBillsRecent } from "@/lib/live/commission-feed";
import { insertCashDoc, listCashDay, listCashOfType, listCashStore, nextCashId } from "@/lib/records/shop-cash";
import { addRefusal, cashRuleEntry, duplicateKind, readsLikeReward, rewardDue, rewardPhotos, slipFarFromTill, tillCard } from "@/lib/shop-cash-rules";
import { getShopCash, shopCashShop } from "@/lib/live/shop-cash-feed";
import { pktToday } from "@/lib/services/dates";
import { countBeforeBaseline, pettyBoxEntry, pettyPendingNow, pettyShort } from "@/lib/petty-box";

const isFinance = (email: string) => !shopLock(email) && CASH_FINANCE_ROLES.has(person(email)?.role || "");

export function cashText(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

/** Timestamp in Pakistan time, in the format the cash book already uses: "2026-12-03 14:05:00". */
export function pktStamp(at = new Date()) {
  return new Date(at.getTime() + 5 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
}

function whole(value: string, min: number, max: number) {
  if (value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** A picture from the form: its bytes, "none" when the field is empty, "bad" when it is not a picture we keep. */
async function readPicture(file: FormDataEntryValue | null): Promise<{ bytes: Buffer; contentType: string } | "none" | "bad"> {
  if (!file || typeof file !== "object" || !("arrayBuffer" in file) || file.size <= 0) return "none";
  const bytes = Buffer.from(await file.arrayBuffer());
  const contentType = String(file.type || "").toLowerCase();
  return checkSlip(contentType, bytes) ? "bad" : { bytes, contentType };
}

function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

type RewardPurchase = Awaited<ReturnType<typeof getBillsRecent>>["purchases"][number];
type RewardLookup =
  | { flag: "2" | "nobill" | "giftcard"; purchase: null; owed: null }
  | { flag: "" | "nonumber" | "noreward" | "paid"; purchase: RewardPurchase; owed: { paid: number; due: number } };

/** What one bill's purchase earns at this shop and what is still due on it. `flag` says why nothing can be paid ("" = it can). */
export async function findReward(code: string, bill: string): Promise<RewardLookup> {
  let purchase: RewardPurchase | undefined;
  let book: CashDoc[] = [];
  let gift = false;
  try {
    const bills = await getBillsRecent();
    gift = bills.gift_bills.some((row) => row.loc === code && row.no.toUpperCase() === bill);
    purchase = bills.purchases.find((row) => row.loc === code && row.bills.some((b) => b.no.trim().toUpperCase() === bill));
    if (purchase) book = await listCashOfType(code, "expense");
  } catch {
    return { flag: "2", purchase: null, owed: null };
  }
  if (!purchase) return { flag: gift ? "giftcard" : "nobill", purchase: null, owed: null };
  const owed = rewardDue(
    { reward: purchase.reward, bills: purchase.bills.map((b) => b.no) },
    book.map((row) => {
      const d = (row.details || {}) as Record<string, unknown>;
      const list = Array.isArray(d.bills) ? d.bills.map(String) : d.bill ? [String(d.bill)] : [];
      return { type: String(row.type), void: !!row.void, category: String(d.category || ""), bills: list, amount: Math.round(Number(row.amount) || 0) };
    }),
  );
  const flag = purchase.number_missing ? "nonumber" : purchase.reward <= 0 ? "noreward" : owed.due <= 0 ? "paid" : "";
  return { flag, purchase, owed };
}

/**
 * Checks and stores one entry for `code` (already checked as a shop the person may record for). Returns "saved", or the
 * flag naming what was wrong. The fields used depend on the type; the others are ignored.
 */
export async function saveCashEntry(formData: FormData, email: string, code: string, type: string): Promise<string> {
  const date = cashText(formData.get("date"), 10);
  if (!CASH_TYPES.some((t) => t.id === type)) return "1";
  if (!isDay(date) || date > pktToday()) return "date";

  const details: Record<string, unknown> = {};
  // "Save anyway": the person has read the warning (a slip far from the till, or what looks like a repeat) and confirms
  const confirmed = cashText(formData.get("ack"), 3) === "1";
  let amount = 0;
  const pictures: { of: string; bytes: Buffer; contentType: string }[] = [];
  const reward = type === "expense" && cashText(formData.get("category"), 10) === REWARD_CATEGORY.code;
  if (reward) {
    // A till-cash reward names a bill. The amount is not typed: it is the reward the till says the purchase earned, less
    // what is already recorded on its bills, so a reward can be neither invented nor paid twice.
    const bill = cashText(formData.get("bill"), 40).toUpperCase().replace(/\s+/g, "");
    if (!bill) return "bill";
    const found = await findReward(code, bill);
    if (found.flag) return found.flag;
    const { purchase, owed } = found;
    amount = owed.due;
    // Finance may record a different amount with a written reason (the live dashboard's override): a slab that changed
    // after the sale, a reward agreed by hand. Nobody else can: for a shop the amount is always the slab's.
    const typed = whole(cashText(formData.get("override_amount"), 12), 1, MAX_CASH_AMOUNT);
    const reason = cashText(formData.get("override_reason"), 200);
    if (typed !== null || reason) {
      if (!isFinance(email)) return "overridewho";
      if (typed === null || reason.length < 8) return "override";
      amount = typed;
      details.override = reason;
      details.slab_due = owed.due;
    }
    details.category = REWARD_CATEGORY.code;
    details.category_name = REWARD_CATEGORY.name;
    details.what = `Till-cash reward - ${purchase.name}${purchase.bills.length > 1 ? ` - ${purchase.bills.length} bills` : ""}`;
    details.bill = bill;
    details.bills = purchase.bills.map((b) => b.no);
    details.purchase_date = purchase.d;
    details.purchase_net = purchase.net;
    details.paid_base = purchase.paid_base;
    details.slab_reward = purchase.reward;
    details.seller_code = purchase.code;
    details.seller_name = purchase.name;
    details.sellers = purchase.sellers;
    details.customer = purchase.cust;
    details.flags = flagsFor("", purchase.flags);
    details.invoice = "";
    // One photo of every bill, and the card slip when any of it was paid by card. The bills are the ones the server found,
    // so a photo the form did not ask for (the bill was never checked) is missed here and the entry is refused.
    for (const photo of rewardPhotos(purchase.bills)) {
      const picture = await readPicture(formData.get(photo.field));
      if (picture === "none") return "rewardphoto";
      if (picture === "bad") return "photo";
      pictures.push({ of: photo.of, ...picture });
    }
  } else if (type === "count") {
    const drawer = whole(cashText(formData.get("drawer"), 12), 0, MAX_CASH_AMOUNT);
    const petty = whole(cashText(formData.get("petty"), 12), 0, MAX_CASH_AMOUNT);
    if (drawer === null || petty === null) return "1";
    details.drawer = drawer;
    details.petty = petty;
  } else {
    const value = whole(cashText(formData.get("amount"), 12), 1, MAX_CASH_AMOUNT);
    if (value === null) return "amount";
    amount = value;
  }
  if (type === "deposit") {
    const ref = cashText(formData.get("bank_ref"), 30);
    if (!ref) return "ref";
    details.bank_ref = ref;
    details.bank = cashText(formData.get("bank"), 40);
  } else if (type === "petty_deposit") {
    // last month's leftover petty cash going to the bank: the bank and the slip number, and the slip photo (checked below)
    details.bank = cashText(formData.get("bank"), 60);
    details.slip_no = cashText(formData.get("bank_ref"), 40);
  } else if (type === "petty_topup" || type === "petty_in") {
    const source = cashText(formData.get("source"), 40);
    if (!source) return "source";
    details.source = source;
  } else if (type === "expense" && !reward) {
    const category = EXPENSE_CATEGORIES.find((c) => c.code === cashText(formData.get("category"), 4));
    const what = cashText(formData.get("what"), 80);
    if (!category || !what) return "1";
    if (readsLikeReward(what, formData.get("invoice"), formData.get("note"))) return "rewardtext";
    details.category = category.code;
    details.category_name = category.name;
    details.what = what;
    details.invoice = cashText(formData.get("invoice"), 40);
    details.bill = cashText(formData.get("bill"), 40);
  } else if (type === "card_settlement") {
    const batch = cashText(formData.get("batch"), 20);
    const terminal = cashText(formData.get("terminal"), 10);
    if (!batch || !terminal) return "1";
    details.batch = batch;
    details.terminal = terminal;
    if (!/^[\w\-\/ ]*$/.test(batch) || !/^[\w\-]*$/.test(terminal)) return "cardtext";
    // The till figure is read here, never typed: a figure from the browser proved nothing about the slip. When the feed
    // has nothing for that day (it could not be read, or the day is too old) the slip is saved with no figure beside it.
    let till: ReturnType<typeof tillCard> = null;
    try {
      till = tillCard(shopCashShop(await getShopCash(), code), date);
    } catch {
      till = null;
    }
    const far = slipFarFromTill(amount, till);
    if (far && !confirmed) return "cardgap";
    details.till_at_record = till ? till.till : null;
    details.till_partial = till ? till.partial : null;
    details.variance_ack = far;
  }

  // The slip picture is optional, except on a card settlement, a staff till reward, an alteration and a petty cash deposit. A picture that cannot be read is refused rather than dropped, so nobody believes it was kept.
  if (SLIP_TYPES.has(type) && !reward) {
    const picture = await readPicture(formData.get("slip"));
    if (picture === "bad") return "photo";
    if (picture !== "none") pictures.push({ of: "", ...picture });
  }
  const slip = pictures.length > 0;
  if (type === "expense" && !reward && EXPENSE_PHOTO_REQUIRED.has(String(details.category || "")) && !slip) return "receiptphoto";
  if (type === "petty_deposit" && !slip) return "pettyslip";
  if (type === "card_settlement" && !slip) return "cardslip";

  const at = pktStamp();
  try {
    // The live dashboard's entry rules: no back-dating past 31 days, no adding to a closed petty month, and no cash
    // movement before the shop's opening count. Finance is exempt. Checked before the photo is stored.
    const store = await listCashStore(code);
    if (!isFinance(email)) {
      const refusal = addRefusal(store.map(cashRuleEntry), type, date, false, pktToday());
      if (refusal) return refusal;
      const box = store.map(pettyBoxEntry);
      // a count dated before the shop's first count would become the new baseline and rewrite every balance since
      if (type === "count" && countBeforeBaseline(box, date)) return "countearly";
      // the petty lock: the box cannot pay an expense it does not hold, today or on the day the expense is dated
      if (type === "expense" && pettyShort(box, { date, amount, at }, pktToday())) return "pettyshort";
      // only last month's leftover is waiting for the bank; anything else finance records
      if (type === "petty_deposit" && amount > Math.max(0, pettyPendingNow(box, pktToday()) ?? 0)) return "overpending";
    }
    const sameDay = await listCashDay(code, date);
    const book = sameDay.map((row) => ({
      type: String(row.type),
      date: String(row.date),
      amount: Math.round(Number(row.amount) || 0),
      at: String(row.at || ""),
      ref: String(((row.details || {}) as Record<string, unknown>).bank_ref || ""),
      terminal: String(((row.details || {}) as Record<string, unknown>).terminal || ""),
      void: !!row.void,
    }));
    const repeat = duplicateKind(book, { type, date, amount, ref: String(details.bank_ref || ""), terminal: String(details.terminal || "") }, at);
    if (repeat === "same") return "dup";
    if (repeat === "likely" && !confirmed) return "dupask";

    const id = await nextCashId(code);
    const doc: CashDoc = {
      id,
      type,
      at,
      by: email,
      by_name: person(email)?.name || email.split("@")[0],
      store: code,
      date,
      amount,
      details,
      note: cashText(formData.get("note"), 200),
    };
    if (pictures.length) {
      try {
        const slips: { id: string; of: string }[] = [];
        for (const [i, p] of pictures.entries()) slips.push({ id: (await saveCashSlip({ shopCode: code, entryId: id, bytes: p.bytes, contentType: p.contentType, by: email, no: pictures.length > 1 ? i : undefined })).id, of: p.of });
        doc.slip = { id: slips[0].id };
        if (reward) doc.slips = slips;
      } catch (e) {
        console.warn("[shop-cash] slip not stored:", e instanceof Error ? e.message : "unknown error");
        return "slip";
      }
    }
    await insertCashDoc(doc);
  } catch (e) {
    // the database's own rule (migration 0027): this bill's reward was recorded by another save a moment ago
    if (e instanceof Error && e.message.includes("reward_bill_taken")) return "rewardtwice";
    return "2";
  }
  return "saved";
}
