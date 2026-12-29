"use client";

import { Info } from "@/components/info";
import { CASH_FORMS_MAX_BYTES, CASH_FORMS_MAX_SIDE, CASH_TYPES, EXPENSE_CATEGORIES, REWARD_CATEGORY, SLIP_TYPES } from "@/lib/constants";
import type { CashFormsAction, CashType } from "@/lib/types";
import { useState, type ChangeEvent } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";
import { RewardBillFields } from "@/components/reward-bill";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

/** A label with its control underneath. */
const FIELD = "flex-col items-stretch gap-1 leading-normal font-normal";

/** Shrinks a picture to MAX_SIDE on its longer side and encodes it as JPEG, lowering the quality until it fits. */
export async function shrink(file: File): Promise<File> {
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
    <Label className={FIELD}>
      {label}
      <Input name="slip" type="file" accept="image/*" required={required} onChange={pick} />
      {state === "busy" ? (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
          Preparing the photo…
        </span>
      ) : null}
      {state === "failed" ? <span className="text-xs text-red-700">That photo could not be read. Take it again{required ? "" : ", or save without it"}.</span> : null}
      {required && state !== "ready" ? <span className="text-xs text-muted-foreground">A photo is required. The entry is not saved without it.</span> : null}
    </Label>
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
    cashwho: ["red", "Only the shop itself, its area or regional manager, and finance write in a shop's cash book. Nothing was saved."],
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
    cardslip: ["red", "A card settlement needs the photo of the settlement slip. Attach it, then save again. Nothing was saved."],
    cardtext: ["red", "Batch number and terminal: letters, digits, - and / only."],
    pettyslip: ["red", "A pending petty cash deposit needs the photo of the bank deposit slip. Attach it, then save again. Nothing was saved."],
    overpending: ["red", "That is more than last month's petty cash still waiting to be deposited (see \"Pending petty cash deposit\" on this page). Check the amount; finance records anything else. Nothing was saved."],
    pettyshort: ["red", "The petty box does not hold enough of this month's cash for that expense, on its day or since. Take cash from sales into the box first (a petty cash top-up), then record the expense. Nothing was saved."],
    countearly: ["red", "This shop's first count is the baseline for every balance. A count cannot be dated before it. Ask finance."],
    voidshort: ["red", "Without that entry the petty box would be below zero. Record the correct entry first, then void this one, or ask finance."],
    photo: ["red", "The photo must be a JPEG picture under 900 KB. Take it again, or save without it if it is optional."],
    slip: ["red", "The photo could not be stored, so nothing was saved. Try again in a minute."],
    bill: ["red", "A staff till reward needs the bill number."],
    nobill: ["red", "That bill is not in this shop's till figures since the 1st of last month. Check the number, or try after the next refresh."],
    override: ["red", "A different reward amount needs both the amount and the reason (at least 8 letters). Nothing was saved."],
    overridewho: ["red", "Only finance can record a reward amount different from the slab. Leave those two fields empty."],
    nonumber: ["red", "A bill in that purchase has no valid customer number in GTech, so it earns no staff till reward (rule from 1 December 2026). Nothing was saved."],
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
  return (
    <Alert variant={tone === "red" ? "error" : "success"} className="mt-3">
      <AlertDescription className="text-inherit">{text}</AlertDescription>
    </Alert>
  );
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
    <form action={action} className="mt-4">
      <Card>
        <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <p className="text-sm font-medium sm:col-span-2 xl:col-span-3">New cash entry</p>
          {lockedCode ? (
            <input type="hidden" name="store" value={lockedCode} />
          ) : (
            <Label className={FIELD}>
              Shop
              <NativeSelect name="store" required className="w-full" value={store} onChange={(e) => setStore(e.target.value)}>
                {shops.map((shop) => (
                  <NativeSelectOption key={shop.code} value={shop.code}>{shop.name}</NativeSelectOption>
                ))}
              </NativeSelect>
            </Label>
          )}
          <Label className={FIELD}>
            What is it
            {/* "Staff till reward" is an expense of the reward kind: offered here by name so the shop does not have to find it under Category */}
            <input type="hidden" name="type" value={type} />
            <NativeSelect
              required
              className="w-full"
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
                <NativeSelectOption key={t.id} value={t.id}>{t.label}</NativeSelectOption>,
                t.id === "expense" ? <NativeSelectOption key="reward" value="reward">Staff till reward</NativeSelectOption> : null,
              ])}
            </NativeSelect>
          </Label>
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
            <Label className={FIELD}>
              Day it is for
              <Input name="date" type="date" required max={today} defaultValue={today} />
            </Label>
          )}

          {amountShown ? (
            <Label className={FIELD}>
              {type === "card_settlement" ? "Amount on the settlement slip (Rs)" : "Amount in Rs"}
              <Input name="amount" inputMode="numeric" required placeholder="e.g. 150000" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
            </Label>
          ) : null}

          {type === "deposit" ? <DepositCheck day={depositDay} amount={amountText} openDays={days} latestDay={latest} known={store === defaultCode} /> : null}

          {type === "deposit" ? (
            <>
              <Label className={FIELD}>
                Bank reference
                <Input name="bank_ref" required maxLength={30} placeholder="From the deposit slip" />
              </Label>
              <Label className={FIELD}>
                Bank (optional)
                <Input name="bank" maxLength={40} placeholder="e.g. HBL" />
              </Label>
            </>
          ) : null}

          {type === "petty_deposit" ? (
            <>
              <Label className={FIELD}>
                Deposit slip no. (optional)
                <Input name="bank_ref" maxLength={40} placeholder="From the deposit slip" />
              </Label>
              <Label className={FIELD}>
                Bank (optional)
                <Input name="bank" maxLength={60} placeholder="e.g. HBL" />
              </Label>
              <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-1"><Info label="How this works">This is last month’s leftover petty cash going to the bank. The amount cannot be more than the “Pending petty cash deposit” figure on this page.</Info></p>
            </>
          ) : null}

          {type === "petty_topup" ? (
            <Label className={FIELD}>
              Came from
              <Input name="source" required maxLength={40} placeholder="e.g. sales cash, owner" />
            </Label>
          ) : null}

          {type === "expense" ? (
            <>
              <ExpenseCategory value={category} onChange={setCategory} />
              {reward ? (
                <>
                  <RewardBillFields key={lockedCode || store} store={lockedCode || store} />
                  {finance ? (
                    <>
                      <Label className={FIELD}>
                        Different amount (finance only, Rs)
                        <Input name="override_amount" inputMode="numeric" placeholder="leave empty for the slab amount" />
                      </Label>
                      <Label className={`${FIELD} sm:col-span-2`}>
                        Why the amount differs
                        <Input name="override_reason" maxLength={200} />
                      </Label>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <Label className={FIELD}>
                    What for
                    <Input name="what" required maxLength={80} placeholder="e.g. Rickshaw to bank" />
                  </Label>
                  <Label className={FIELD}>
                    Invoice (optional)
                    <Input name="invoice" maxLength={40} />
                  </Label>
                  <Label className={FIELD}>
                    Bill no. (optional)
                    <Input name="bill" maxLength={40} />
                  </Label>
                </>
              )}
            </>
          ) : null}

          {type === "card_settlement" ? (
            <>
              <Label className={FIELD}>
                Batch no.
                <Input name="batch" required maxLength={20} />
              </Label>
              <Label className={FIELD}>
                Terminal
                <Input name="terminal" required maxLength={10} />
              </Label>
            </>
          ) : null}

          {type === "count" ? (
            <>
              <Label className={FIELD}>
                Cash in the drawer (Rs)
                <Input name="drawer" inputMode="numeric" required placeholder="0" />
              </Label>
              <Label className={FIELD}>
                Cash in the petty box (Rs)
                <Input name="petty" inputMode="numeric" required placeholder="0" />
              </Label>
            </>
          ) : null}

          {SLIP_TYPES.has(type) ? (
            reward ? (
              <SlipField key="reward" required label="Photo of the bill (required)" />
            ) : (
              <SlipField key={type} required={type === "petty_deposit" || type === "card_settlement"} label={type === "deposit" ? "Photo of the deposit slip (optional)" : type === "petty_deposit" ? "Photo of the bank deposit slip (required)" : type === "expense" ? "Photo of the receipt (optional)" : "Photo of the settlement slip (required)"} />
            )
          ) : null}

          <Label className={`${FIELD} sm:col-span-2 xl:col-span-3`}>
            Note (optional)
            <Textarea name="note" rows={2} maxLength={200} className="field-sizing-fixed" />
          </Label>
          <Label className="leading-normal font-normal text-muted-foreground sm:col-span-2 xl:col-span-3">
            <Checkbox name="ack" value="1" />
            Save anyway (only after a warning: I checked the slip and the entries list)
          </Label>
          <div className="sm:col-span-2 xl:col-span-3">
            <SaveButton>Save entry</SaveButton>
          </div>
        </CardContent>
      </Card>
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
    <Label className={FIELD}>
      Sales day this cash is from
      <input type="hidden" name="date" value={day} />
      <NativeSelect
        className="w-full"
        value={other ? "__other" : day}
        onChange={(e) => (e.target.value === "__other" ? onPick(day, true) : onPick(e.target.value, false))}
      >
        {choices.map((c) => (
          <NativeSelectOption key={c.date} value={c.date}>
            {shortDay(c.date)} — {c.still > 0 ? `Rs ${pkr.format(c.still)} still to deposit` : "nothing left to deposit"}
          </NativeSelectOption>
        ))}
        <NativeSelectOption value="__other">Another day…</NativeSelectOption>
      </NativeSelect>
      {other ? <Input type="date" required max={today} value={day} onChange={(e) => onPick(e.target.value, true)} /> : null}
    </Label>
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
    <Label className={FIELD}>
      Category
      <NativeSelect name="category" required className="w-full" value={value} onChange={(e) => onChange(e.target.value)}>
        <NativeSelectOption value="" disabled>Choose</NativeSelectOption>
        <NativeSelectOption value={REWARD_CATEGORY.code}>Staff till-cash reward</NativeSelectOption>
        {EXPENSE_CATEGORIES.map((c) => (
          <NativeSelectOption key={c.code} value={c.code}>{c.name}</NativeSelectOption>
        ))}
      </NativeSelect>
    </Label>
  );
}

/** Voids an entry the shop recorded in error. The original stays visible, marked void, with the reason. */
export function VoidEntryForm({ action }: { action: CashFormsAction }) {
  return (
    <form action={action} className="mt-4">
      <Card>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <p className="text-sm font-medium sm:col-span-2">Void an entry</p>
          <Label className={FIELD}>
            Entry number
            <Input name="id" required maxLength={20} placeholder="e.g. 017-00042" />
          </Label>
          <Label className={FIELD}>
            Why it is void
            <Input name="reason" required maxLength={200} />
          </Label>
          <div className="sm:col-span-2">
            <SaveButton variant="outline">Void it</SaveButton>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
