import { ENTRY_LABELS } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { flagsFor } from "@/lib/bill-flags";
import { cardRecon, cashRecon, expenseRecon, readPeriod, rewardAudit } from "@/lib/cash-period";
import { getCommissionLedger } from "@/lib/live/commission-feed";
import { canReviewRewards, getOutletCash } from "@/lib/live/outlet-cash";
import { csvResponse } from "@/lib/services/csv";
import { isReward } from "@/lib/shop-cash-rules";

export const dynamic = "force-dynamic";

// The Cash tab's period, all sections in one file (the old app's "CSV — all sections"): cash reconciliation, card
// reconciliation, expenses, staff till rewards and the entries. Only the shops this person may see.
export async function GET(req: Request) {
  const email = await requireModule("outlets");
  const u = new URL(req.url);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, u.searchParams.get("shop") || undefined);
  const [data, ledger] = await Promise.all([getOutletCash(shop.code), getCommissionLedger().catch(() => null)]);
  const period = readPeriod({ p: u.searchParams.get("p") || undefined, from: u.searchParams.get("from") || undefined, to: u.searchParams.get("to") || undefined }, data.today, data.feedFrom);
  const { from, to } = period;
  const cash = cashRecon(data.allDays, from, to);
  const card = cardRecon(data.allDays, from, to);
  const exp = expenseRecon(data.allEntries, data.allDays, from, to);
  const rewards = ledger ? rewardAudit(ledger.till, shop.code, data.allEntries, from, to) : null;
  const entries = data.allEntries.filter((e) => e.date >= from && e.date <= to).sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at));
  const blank: string[] = [];
  // The review notes say how bills were joined; only the people who review rewards get them in the file.
  const reviewer = canReviewRewards(email);

  return csvResponse(
    [
      ["Shop cash", shop.name, `${from} to ${to}`],
      ...(data.error ? [["note", data.error]] : []),
      blank,
      ["CASH RECONCILIATION"],
      ["day", "cash sales", "refunds", "to petty box", "should deposit", "deposited here", "in GTech DSR", "difference (day)", "not yet deposited (running)"],
      ...cash.rows.map((r) => [r.d, r.sales, r.refunds, r.topups, r.should, r.deposited, r.filed ? r.gtech ?? 0 : "not punched", r.diff, r.running]),
      ["Total", cash.tot.sales, cash.tot.refunds, cash.tot.topups, cash.tot.should, cash.tot.deposited, cash.tot.gtech, cash.tot.diff, cash.tot.diff],
      blank,
      ["CARD RECONCILIATION"],
      ["day", "card sales", "settled", "difference", "from"],
      ...card.rows.map((r) => [r.d, r.sales, r.settled, r.diff, r.source === "here" ? "slip recorded here" : r.source === "gtech" ? "GTech DSR" : "not settled"]),
      ["Total", card.tot.sales, card.tot.settled, card.tot.diff, ""],
      blank,
      ["EXPENSES BY HEAD"],
      ["head", "entries", "amount"],
      ...exp.heads.map((h) => [h.head, h.n, h.amount]),
      ["Total", exp.rows.length, exp.total],
      ["taken into the petty box from sales", "", exp.topups],
      ["expenses on the Daily Sales Reports", "", exp.gtech],
      blank,
      ["EXPENSES, DAY BY DAY"],
      ["day", "entry", "head", "what", "amount", "by", "receipt"],
      ...exp.rows.map((r) => [r.d, r.id, r.head, r.what, r.amount, r.by, r.slipId ? "yes" : r.oldPhotos ? "in the old app" : "no"]),
      blank,
      ["STAFF TILL-CASH REWARDS"],
      ...(rewards
        ? [
            ["day", "seller", "customer", "bills", "purchase net", "loyalty points", "reward", "recorded", "entry", "flags", "review", "review note", "reviewed by"],
            ...rewards.rows.map((r) => [r.d, r.seller, r.customer, r.bills.join(" + "), r.net, r.redeem, r.reward, r.paid ? r.paid.amount : "not recorded", r.paid?.id || "", reviewer ? flagsFor(email, r.flags).join("; ") : "", r.review ? (r.review.ok ? "looks right" : "not right") : "", r.review?.note || "", r.review?.by || ""]),
            ["Total", "", "", "", "", "", rewards.earned, rewards.recorded],
          ]
        : [["the commission ledger could not be read, so the purchases are not listed"]]),
      blank,
      ["ENTRIES"],
      ["day", "entry", "kind", "amount", "bank or head", "reference or what", "by", "recorded at", "note", "bill no."],
      ...entries.map((e) => [e.date, e.id, isReward(e) ? "Staff till reward" : ENTRY_LABELS[e.type] || e.type, e.amount, e.bank || e.categoryName, e.ref || e.what || e.batch, e.by, e.at, e.note, e.type === "expense" ? e.bills.join(" + ") : ""]),
    ],
    `cash-${shop.code}-${from}-${to}.csv`,
  );
}
