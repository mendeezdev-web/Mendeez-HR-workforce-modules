// What the admin expense sheet tells people: Ata when entries are sent for approval, Shoaib (the finance head) when Ata
// approves. The WhatsApp outbox sends nothing until Ata turns it on; the phone push goes to Ata's phone only, so finance gets
// none. A message says how many and how much. Never what was typed (a title can hold an account number) and never a photo.
// It is called after the save, and nothing here throws: a failed message changes nothing. Server-only.
import { POWERS } from "@/lib/constants";
import type { AdminExpense, PowerId } from "@/lib/types";
import { person } from "@/lib/access";
import { notify } from "@/lib/cron/notify";
import { queueWhatsApp, whatsappSettings } from "@/lib/whatsapp/outbox";

const total = (list: AdminExpense[]) => `Rs ${list.reduce((a, e) => a + e.amount, 0).toLocaleString("en-US")}`;
const count = (n: number) => `${n} admin expense${n === 1 ? "" : "s"}`;

async function send(power: PowerId, key: string, body: string, by: string): Promise<void> {
  try {
    // Ata has two logins, and the number may be filled in under either
    const logins: readonly string[] = POWERS[power].emails;
    const people = (await whatsappSettings())?.people ?? {};
    const email = logins.find((e) => people[e]) ?? logins[0];
    await queueWhatsApp({ type: "expense", key, body, by, person: { email, name: person(email)?.name || email } });
  } catch (e) {
    console.warn("[admin-expenses] message not written:", e instanceof Error ? e.message : "unknown error");
  }
}

export async function tellAtaSent(list: AdminExpense[], by: string): Promise<void> {
  const one = list.length === 1;
  const bare = list.filter((e) => !e.receipt).length;
  const body = `${count(list.length)} from ${list[0].by_name} ${one ? "waits" : "wait"} for your approval: ${total(list)}${bare ? `, ${bare} without a receipt photo` : ""}.\nApprove or reject: the CEO page, or Admin > Expenses.`;
  await Promise.all([
    send("ceo_approver", `sent:${list[0].id}:${list[0].sent_at}`, body, by),
    // the push service is outside the company: no name and no amount
    notify("Admin expenses", `${count(list.length)} ${one ? "waits" : "wait"} for your approval: Admin > Expenses.`, { url: "/admin-desk/expenses" }).catch(() => false),
  ]);
}

export async function tellFinanceApproved(list: AdminExpense[], by: string): Promise<void> {
  const one = list.length === 1;
  const which = one ? `dated ${list[0].date}, from ${list[0].by_name}` : `of ${list[0].date.slice(0, 7)}`;
  await send("finance_head", `approved:${list[0].id}:${list[0].decided_at}`, `Ata approved ${count(list.length)} ${which}: ${total(list)}.\nPost ${one ? "it" : "them"} in GTech, then mark ${one ? "it" : "each one"} posted with the voucher number: Admin > Expenses.`, by);
}
