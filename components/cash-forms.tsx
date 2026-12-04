"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CASH_TYPES, EXPENSE_CATEGORIES, type CashType } from "@/lib/shop-cash-rules";

const SELECT = "rounded-md border bg-background px-2 py-1.5 text-sm";

type Action = (formData: FormData) => void | Promise<void>;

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
}: {
  action: Action;
  shops: { code: string; name: string }[];
  lockedCode: string | null;
  defaultCode: string;
  today: string;
}) {
  const [type, setType] = useState<CashType>("deposit");
  const amountShown = type !== "count";
  return (
    <form action={action} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2 xl:grid-cols-3">
      <p className="text-sm font-medium sm:col-span-2 xl:col-span-3">New cash entry</p>
      {lockedCode ? (
        <input type="hidden" name="store" value={lockedCode} />
      ) : (
        <label className="flex flex-col gap-1 text-sm">
          Shop
          <select name="store" required className={SELECT} defaultValue={defaultCode}>
            {shops.map((shop) => (
              <option key={shop.code} value={shop.code}>{shop.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        What is it
        <select name="type" required className={SELECT} value={type} onChange={(e) => setType(e.target.value as CashType)}>
          {CASH_TYPES.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Day it is for
        <Input name="date" type="date" required max={today} defaultValue={today} />
      </label>

      {amountShown ? (
        <label className="flex flex-col gap-1 text-sm">
          Amount in Rs
          <Input name="amount" inputMode="numeric" required placeholder="e.g. 150000" />
        </label>
      ) : null}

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

      {type === "petty_topup" ? (
        <label className="flex flex-col gap-1 text-sm">
          Came from
          <Input name="source" required maxLength={40} placeholder="e.g. sales cash, owner" />
        </label>
      ) : null}

      {type === "expense" ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Category
            <select name="category" required className={SELECT} defaultValue="">
              <option value="" disabled>Choose</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </select>
          </label>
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
          <label className="flex flex-col gap-1 text-sm">
            Till total at the time (optional, Rs)
            <Input name="till" inputMode="numeric" />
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

      <label className="flex flex-col gap-1 text-sm sm:col-span-2 xl:col-span-3">
        Note (optional)
        <Textarea name="note" rows={2} maxLength={200} />
      </label>
      <div className="sm:col-span-2 xl:col-span-3">
        <Button type="submit" size="sm">Save entry</Button>
      </div>
    </form>
  );
}

/** Voids an entry the shop recorded in error. The original stays visible, marked void, with the reason. */
export function VoidEntryForm({ action }: { action: Action }) {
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
        <Button type="submit" size="sm" variant="outline">Void it</Button>
      </div>
    </form>
  );
}
