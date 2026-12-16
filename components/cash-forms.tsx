"use client";

import { Info } from "@/components/info";
import { CASH_FORMS_MAX_BYTES, CASH_FORMS_MAX_SIDE, CASH_TYPES, EXPENSE_CATEGORIES, REWARD_CATEGORY, SELECT_SM, SLIP_TYPES } from "@/lib/constants";
import type { CashFormsAction, CashType } from "@/lib/types";
import { useState, type ChangeEvent } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** Shrinks a picture to MAX_SIDE on its longer side and encodes it as JPEG, lowering the quality until it fits. */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, CASH_FORMS_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= CASH_FORMS_MAX_BYTES) return new File([blob], "slip.jpg", { type: "image/jpeg" });
  }
  throw new Error("too large");
}

/**
 * Optional photo of the slip. The picture is shrunk on the phone and put back into the same file field, so it is sent
 * with the form. When it cannot be read the field is cleared and the shop is told, rather than saving a broken picture.
 */
export function SlipField({ label, required = false }: { label: string; required?: boolean }) {
  const [state, setState] = useState<"" | "busy" | "ready" | "failed">("");
  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return setState("");
    setState("busy");
    try {
      const small = await shrink(file);
      const list = new DataTransfer();
      list.items.add(small);
      input.files = list.files;
      setState("ready");
    } catch {
      input.value = "";
      setState("failed");
    }
  }
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <Input name="slip" type="file" accept="image/*" required={required} onChange={pick} />
      {state === "busy" ? <span className="text-xs text-muted-foreground">Preparing the photo…</span> : null}
      {state === "failed" ? <span className="text-xs text-red-700">That photo could not be read. Take it again{required ? "" : ", or save without it"}.</span> : null}
      {required && state !== "ready" ? <span className="text-xs text-muted-foreground">A photo is required. The entry is not saved without it.</span> : null}
    </label>
  );
}

/** Save button that cannot be pressed twice while the save is running. */
export function SaveButton({ children, variant }: { children: string; variant?: "outline" }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant={variant} disabled={pending}>
      {pending ? "Saving…" : children}
    </Button>
  );
}

/** Messages after a cash save, from the ?saved / ?e flags the actions redirect with. */
export function CashNotice({ flag }: { flag: string | undefined }) {
  if (!flag) return null;
  const messages: Record<string, [string, string]> = {
    saved: ["emerald", "Saved to the cash book."],
    "1": ["red", "Check the form. Something was missing or not valid."],
    "2": ["red", "Could not save. Try again in a minute."],
    date: ["red", "The day must be a date, not in the future."],
    amount: ["red", "The amount must be a whole number of rupees."],
    ref: ["red", "A deposit needs its bank reference."],
    source: ["red", "A top-up needs where the cash came from."],
    void: ["red", "That entry is already void, or it is a void itself."],
    reason: ["red", "Say why the entry is being voided."],
    voidtype: ["red", "Only the shop's own entries can be voided (deposit, top-up, expense, card settlement, count). Ask finance."],
    voidold: ["red", "That entry is more than 31 days old. Ask finance to void it."],
    voidclosed: ["red", "That month's petty cash record is closed. Ask finance."],
    voidverified: ["red", "Finance has already verified this shop through that day. Ask finance."],
    voidmatched: ["red", "Finance matched this deposit to the bank statement. Ask finance."],
    voidsettled: ["red", "Finance already ticked the bank credit for that day. Ask finance."],
    voidreviewed: ["red", "This reward was already reviewed. Ask finance."],
    voidgolive: ["red", "The first count is the baseline for this shop. Ask finance."],
    voidrace: ["red", "That entry was changed by someone else at the same moment. Nothing was voided; open the page again."],
    backdate: ["red", "That day is more than 31 days back. Ask finance to record it."],
    closed: ["red", "That month's petty cash record is closed. Ask finance to record it."],
    golive: ["red", "This shop has no opening count yet. Record the count of the drawer and the petty box first."],
    dup: ["red", "That deposit is already in the book (same day, amount and bank reference). It was not saved again. Check the entries list below."],
    dupask: ["red", "An entry of the same kind, day and amount is already in the book. Nothing was saved. Check the entries list below; if this one is a separate entry, tick \"Save anyway\" and save again."],
    cardgap: ["red", "That slip amount is far from what the till took on card that day. Nothing was saved. Check the day and the amount; if the slip is right, tick \"Save anyway\" and save again."],
    cardtext: ["red", "Batch number and terminal: letters, digits, - and / only."],
    pettyslip: ["red", "A pending petty cash deposit needs the photo of the bank deposit slip. Attach it, then save again. Nothing was saved."],
    overpending: ["red", "That is more than last month's petty cash still waiting to be deposited (see \"Pending petty cash deposit\" on this page). Check the amount; finance records anything else. Nothing was saved."],
    pettyshort: ["red", "The petty box does not hold enough of this month's cash for that expense, on its day or since. Take cash from sales into the box first (a petty cash top-up), then record the expense. Nothing was saved."],
    countearly: ["red", "This shop's first count is the baseline for every balance. A count cannot be dated before it. Ask finance."],
    voidshort: ["red", "Without that entry the petty box would be below zero. Record the correct entry first, then void this one, or ask finance."],
    photo: ["red", "The photo must be a JPEG picture under 900 KB. Take it again, or save without it."],
    slip: ["red", "The photo could not be stored, so nothing was saved. Try again, or save without the photo."],
    bill: ["red", "A staff till reward needs the bill number."],
    nobill: ["red", "That bill is not in this shop's till figures since the 1st of last month. Check the number, or try after the next refresh."],
    override: ["red", "A different reward amount needs both the amount and the reason (at least 8 letters). Nothing was saved."],
    overridewho: ["red", "Only finance can record a reward amount different from the slab. Leave those two fields empty."],
    noreward: ["red", "That purchase is below the lowest reward slab, so it earns no till reward."],
    paid: ["red", "The reward on that purchase is already recorded in full."],
    rewardphoto: ["red", "A staff till reward needs a photo of the bill. Attach the photo, then save again. Nothing was saved."],
    receiptphoto: ["red", "Alteration needs the receipt photo. Take a picture of the tailor's slip and attach it, then save again. Nothing was saved."],
    review: ["red", "Only finance and the area or regional managers review staff till rewards."],
    reviewnote: ["red", "Say in a few words why the reward is not right (at least 4 letters)."],
  };
  const hit = messages[flag];
  if (!hit) return null;
  const [tone, text] = hit;
  return <p className={`mt-3 rounded-md px-3 py-2 text-sm ${tone === "red" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>{text}</p>;
}

/**
 * The cash entry form. Choosing the type shows only the fields that type needs. The server checks the same rules,
 * so a hidden field can never slip through.
 */
export function CashEntryForm({
  action,
  shops,
  lockedCode,
  defaultCode,
  today,
  openDays = [],
  latestDay = "",
  finance = false,
}: {
  /** finance may record a reward amount different from the slab, with a reason */
  finance?: boolean;
  action: CashFormsAction;
  shops: { code: string; name: string }[];
  lockedCode: string | null;
  defaultCode: string;
  today: string;
  /** sales days of the chosen shop that still have cash to deposit, newest first */
  openDays?: { date: string; still: number }[];
  /** the latest full sales day of the chosen shop */
  latestDay?: string;
}) {
  const [type, setType] = useState<CashType>("deposit");
  const [category, setCategory] = useState("");
  const firstDay = openDays[0]?.date || latestDay || today;
  const [depositDay, setDepositDay] = useState(firstDay);
  const [otherDay, setOtherDay] = useState(!openDays.length && !latestDay);
  const [amountText, setAmountText] = useState("");
  const [store, setStore] = useState(defaultCode);
  // The open days belong to the shop the page shows. For another shop chosen in the form, the day is typed.
  const days = store === defaultCode ? openDays : [];
  const latest = store === defaultCode ? latestDay : "";
  const typedDay = otherDay || (!days.length && !latest);
  const reward = type === "expense" && category === REWARD_CATEGORY.code;
  const amountShown = type !== "count" && !reward;
  return (
    <form action={action} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2 xl:grid-cols-3">
      <p className="text-sm font-medium sm:col-span-2 xl:col-span-3">New cash entry</p>
      {lockedCode ? (
        <input type="hidden" name="store" value={lockedCode} />
      ) : (
        <label className="flex flex-col gap-1 text-sm">
          Shop
          <select name="store" required className={SELECT_SM} value={store} onChange={(e) => setStore(e.target.value)}>
            {shops.map((shop) => (
              <option key={shop.code} value={shop.code}>{shop.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        What is it
        {/* "Staff till reward" is an expense of the reward kind: offered here by name so the shop does not have to find it under Category */}
        <input type="hidden" name="type" value={type} />
        <select
          required
          className={SELECT_SM}
          value={reward ? "reward" : type}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "reward") {
              setType("expense");
              setCategory(REWARD_CATEGORY.code);
            } else {
              setType(v as CashType);
              if (category === REWARD_CATEGORY.code) setCategory("");
            }
          }}
        >
          {CASH_TYPES.map((t) => [
            <option key={t.id} value={t.id}>{t.label}</option>,
            t.id === "expense" ? <option key="reward" value="reward">Staff till reward</option> : null,
          ])}
        </select>
      </label>
      {type === "deposit" ? (
        <DepositDay
          today={today}
          openDays={days}
          latestDay={latest}
          day={depositDay}
          other={typedDay}
          onPick={(day, other) => {
            setDepositDay(day);
            setOtherDay(other);
          }}
        />
      ) : (
        <label className="flex flex-col gap-1 text-sm">
          Day it is for
          <Input name="date" type="date" required max={today} defaultValue={today} />
        </label>
      )}

      {amountShown ? (
        <label className="flex flex-col gap-1 text-sm">
          Amount in Rs
          <Input name="amount" inputMode="numeric" required placeholder="e.g. 150000" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </label>
      ) : null}

      {type === "deposit" ? <DepositCheck day={depositDay} amount={amountText} openDays={days} latestDay={latest} known={store === defaultCode} /> : null}

      {type === "deposit" ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Bank reference
            <Input name="bank_ref" required maxLength={30} placeholder="From the deposit slip" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Bank (optional)
            <Input name="bank" maxLength={40} placeholder="e.g. HBL" />
          </label>
        </>
      ) : null}

      {type === "petty_deposit" ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Deposit slip no. (optional)
            <Input name="bank_ref" maxLength={40} placeholder="From the deposit slip" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Bank (optional)
            <Input name="bank" maxLength={60} placeholder="e.g. HBL" />
          </label>
          <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-1"><Info label="How this works">This is last month’s leftover petty cash going to the bank. The amount cannot be more than the “Pending petty cash deposit” figure on this page.</Info></p>
        </>
      ) : null}

      {type === "petty_topup" ? (
        <label className="flex flex-col gap-1 text-sm">
          Came from
          <Input name="source" required maxLength={40} placeholder="e.g. sales cash, owner" />
        </label>
      ) : null}

      {type === "expense" ? (
        <>
          <ExpenseCategory value={category} onChange={setCategory} />
          {reward ? (
            <>
              <label className="flex flex-col gap-1 text-sm">
                Bill no. of the purchase
                <Input name="bill" required maxLength={40} placeholder="e.g. SMDT-051226-0007" />
              </label>
              <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-1"><Info label="How this works">The amount is the reward the till says this purchase earned, less anything already paid on its bills.</Info></p>
              {finance ? (
                <>
                  <label className="flex flex-col gap-1 text-sm">
                    Different amount (finance only, Rs)
                    <Input name="override_amount" inputMode="numeric" placeholder="leave empty for the slab amount" />
                  </label>
                  <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                    Why the amount differs
                    <Input name="override_reason" maxLength={200} />
                  </label>
                </>
              ) : null}
            </>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-sm">
                What for
                <Input name="what" required maxLength={80} placeholder="e.g. Rickshaw to bank" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Invoice (optional)
                <Input name="invoice" maxLength={40} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Bill no. (optional)
                <Input name="bill" maxLength={40} />
              </label>
            </>
          )}
        </>
      ) : null}

      {type === "card_settlement" ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Batch no.
            <Input name="batch" required maxLength={20} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Terminal
            <Input name="terminal" required maxLength={10} />
          </label>
        </>
      ) : null}

      {type === "count" ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Cash in the drawer (Rs)
            <Input name="drawer" inputMode="numeric" required placeholder="0" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Cash in the petty box (Rs)
            <Input name="petty" inputMode="numeric" required placeholder="0" />
          </label>
        </>
      ) : null}

      {SLIP_TYPES.has(type) ? (
        reward ? (
          <SlipField key="reward" required label="Photo of the bill (required)" />
        ) : (
          <SlipField key={type} required={type === "petty_deposit"} label={type === "deposit" ? "Photo of the deposit slip (optional)" : type === "petty_deposit" ? "Photo of the bank deposit slip (required)" : type === "expense" ? "Photo of the receipt (optional)" : "Photo of the batch slip (optional)"} />
        )
      ) : null}

      <label className="flex flex-col gap-1 text-sm sm:col-span-2 xl:col-span-3">
        Note (optional)
        <Textarea name="note" rows={2} maxLength={200} />
      </label>
      <label className="flex items-center gap-2 text-sm text-muted-foreground sm:col-span-2 xl:col-span-3">
        <input type="checkbox" name="ack" value="1" className="size-4" />
        Save anyway (only after a warning: I checked the slip and the entries list)
      </label>
      <div className="sm:col-span-2 xl:col-span-3">
        <SaveButton>Save entry</SaveButton>
      </div>
    </form>
  );
}

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function shortDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * The sales day a deposit is for. A deposit is dated by the sales day its cash came from, not the day of the bank visit
 * (the old app's rule): the list offers the days still open, newest first, and "another day" for anything else.
 * A deposit dated a day with no full till figures yet (today) is not in any day's figure until those figures arrive.
 */
function DepositDay({
  today,
  openDays,
  latestDay,
  day,
  other,
  onPick,
}: {
  today: string;
  openDays: { date: string; still: number }[];
  latestDay: string;
  day: string;
  other: boolean;
  onPick: (day: string, other: boolean) => void;
}) {
  const choices = [...openDays];
  if (latestDay && !choices.some((c) => c.date === latestDay)) choices.unshift({ date: latestDay, still: 0 });
  return (
    <label className="flex flex-col gap-1 text-sm">
      Sales day this cash is from
      <input type="hidden" name="date" value={day} />
      <select
        className={SELECT_SM}
        value={other ? "__other" : day}
        onChange={(e) => (e.target.value === "__other" ? onPick(day, true) : onPick(e.target.value, false))}
      >
        {choices.map((c) => (
          <option key={c.date} value={c.date}>
            {shortDay(c.date)} — {c.still > 0 ? `Rs ${pkr.format(c.still)} still to deposit` : "nothing left to deposit"}
          </option>
        ))}
        <option value="__other">Another day…</option>
      </select>
      {other ? <Input type="date" required max={today} value={day} onChange={(e) => onPick(e.target.value, true)} /> : null}
    </label>
  );
}

/** Compares the slip amount with what the chosen day still had to deposit. A warning only: the save is never blocked. */
function DepositCheck({ day, amount, openDays, latestDay, known }: { day: string; amount: string; openDays: { date: string; still: number }[]; latestDay: string; known: boolean }) {
  const open = openDays.find((d) => d.date === day);
  const amt = Number(amount);
  let text = "";
  let warn = false;
  if (!day || !known) return null;
  if (!latestDay || day > latestDay) {
    text = `The till has no full figures for ${shortDay(day)} yet, so this deposit will not show in any day's figure until it has. Date it by the sales day the cash came from.`;
    warn = true;
  } else {
    const still = open ? open.still : 0;
    if (!(amt > 0)) text = `${shortDay(day)}: Rs ${pkr.format(still)} still to deposit.`;
    else if (Math.abs(Math.round(amt) - still) <= 1) text = `Matches what ${shortDay(day)} still had to deposit.`;
    else if (still === 0) {
      text = `Nothing is left to deposit for ${shortDay(day)}; this slip would show as an excess on that day. Check the day.`;
      warn = true;
    } else {
      warn = true;
      text = `${shortDay(day)} still had Rs ${pkr.format(still)} to deposit; this slip is Rs ${pkr.format(Math.round(amt))}. ${amt > still ? "If one slip covers several days, record one deposit per sales day." : "The rest stays as still to deposit for that day."} You can still save.`;
    }
  }
  return <p className={`text-sm sm:col-span-2 xl:col-span-3 ${warn ? "text-amber-700" : "text-muted-foreground"}`}>{text}</p>;
}

/** The expense category, with the staff till reward first. Choosing the reward changes the fields the form asks for. */
export function ExpenseCategory({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      Category
      <select name="category" required className={SELECT_SM} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>Choose</option>
        <option value={REWARD_CATEGORY.code}>Staff till-cash reward</option>
        {EXPENSE_CATEGORIES.map((c) => (
          <option key={c.code} value={c.code}>{c.name}</option>
        ))}
      </select>
    </label>
  );
}

/** Voids an entry the shop recorded in error. The original stays visible, marked void, with the reason. */
export function VoidEntryForm({ action }: { action: CashFormsAction }) {
  return (
    <form action={action} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2">
      <p className="text-sm font-medium sm:col-span-2">Void an entry</p>
      <label className="flex flex-col gap-1 text-sm">
        Entry number
        <Input name="id" required maxLength={20} placeholder="e.g. 017-00042" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Why it is void
        <Input name="reason" required maxLength={200} />
      </label>
      <div className="sm:col-span-2">
        <SaveButton variant="outline">Void it</SaveButton>
      </div>
    </form>
  );
}
