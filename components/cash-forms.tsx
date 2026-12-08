"use client";

import { useState, type ChangeEvent } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CASH_TYPES, EXPENSE_CATEGORIES, REWARD_CATEGORY, SLIP_TYPES, type CashType } from "@/lib/shop-cash-rules";

const MAX_SIDE = 1600;   // px. The phone shrinks the picture so it fits in the save form (the server takes up to 900 KB).
const MAX_BYTES = 880 * 1024;

/** Shrinks a picture to MAX_SIDE on its longer side and encodes it as JPEG, lowering the quality until it fits. */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= MAX_BYTES) return new File([blob], "slip.jpg", { type: "image/jpeg" });
  }
  throw new Error("too large");
}

/**
 * Optional photo of the slip. The picture is shrunk on the phone and put back into the same file field, so it is sent
 * with the form. When it cannot be read the field is cleared and the shop is told, rather than saving a broken picture.
 */
export function SlipField({ label }: { label: string }) {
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
      <Input name="slip" type="file" accept="image/*" onChange={pick} />
      {state === "busy" ? <span className="text-xs text-muted-foreground">Preparing the photo…</span> : null}
      {state === "failed" ? <span className="text-xs text-red-700">That photo could not be read. Take it again, or save without it.</span> : null}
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
    dup: ["red", "That entry is already in the book (same day, amount and reference, or saved a moment ago). It was not saved again. Check the entries list below."],
    photo: ["red", "The photo must be a JPEG picture under 900 KB. Take it again, or save without it."],
    slip: ["red", "The photo could not be stored, so nothing was saved. Try again, or save without the photo."],
    bill: ["red", "A staff till reward needs the bill number."],
    nobill: ["red", "That bill is not in this shop's till figures for this month. Check the number, or try after the next refresh. A bill from an earlier month is recorded by finance."],
    noreward: ["red", "That purchase is below the lowest reward slab, so it earns no till reward."],
    paid: ["red", "The reward on that purchase is already recorded in full."],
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
  const [category, setCategory] = useState("");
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
          <ExpenseCategory value={category} onChange={setCategory} />
          {reward ? (
            <>
              <label className="flex flex-col gap-1 text-sm">
                Bill no. of the purchase
                <Input name="bill" required maxLength={40} placeholder="e.g. SMDT-051226-0007" />
              </label>
              <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-1">The amount is the reward the till says this purchase earned, less anything already paid on its bills.</p>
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

      {SLIP_TYPES.has(type) ? (
        <SlipField key={type} label={type === "deposit" ? "Photo of the deposit slip (optional)" : type === "expense" ? "Photo of the receipt (optional)" : "Photo of the batch slip (optional)"} />
      ) : null}

      <label className="flex flex-col gap-1 text-sm sm:col-span-2 xl:col-span-3">
        Note (optional)
        <Textarea name="note" rows={2} maxLength={200} />
      </label>
      <div className="sm:col-span-2 xl:col-span-3">
        <SaveButton>Save entry</SaveButton>
      </div>
    </form>
  );
}

/** The expense category, with the staff till reward first. Choosing the reward changes the fields the form asks for. */
export function ExpenseCategory({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      Category
      <select name="category" required className={SELECT} value={value} onChange={(e) => onChange(e.target.value)}>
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
        <SaveButton variant="outline">Void it</SaveButton>
      </div>
    </form>
  );
}
