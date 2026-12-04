"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addPettyCorrection, addPettyExpense, addPettyTopup, setPettyFloat } from "@/lib/actions/petty-cash";
import { PETTY_MESSAGES } from "@/lib/petty-cash-rules";

/** The result of the last save, from the ?e= flag the action redirects with. */
export function PettyNotice({ flag }: { flag: string | undefined }) {
  const hit = flag ? PETTY_MESSAGES[flag] : undefined;
  if (!hit) return null;
  const [tone, text] = hit;
  return <p className={`mt-3 rounded-md px-3 py-2 text-sm ${tone === "red" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>{text}</p>;
}

const FORM = "mt-3 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2 xl:grid-cols-4";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex flex-col gap-1 text-sm">{label}{children}</label>;
}

/** Expense from the petty box. Shown to Finance and to the shop's own login. */
export function ExpenseForm({ code, float }: { code: string; float: number }) {
  return (
    <form action={addPettyExpense} className={FORM}>
      <p className="text-sm font-medium sm:col-span-2 xl:col-span-4">Record an expense from the petty box</p>
      <input type="hidden" name="store" value={code} />
      <Field label="Amount (Rs)">
        <Input name="amount" inputMode="numeric" required placeholder="e.g. 850" />
      </Field>
      <Field label="What for">
        <Input name="description" required maxLength={120} placeholder="e.g. Water bottles" />
      </Field>
      <Field label="Invoice no. (if any)">
        <Input name="invoice" maxLength={60} />
      </Field>
      <div className="flex items-end">
        <Button type="submit" disabled={float <= 0}>Save expense</Button>
      </div>
      {float <= 0 ? <p className="text-sm text-amber-700 sm:col-span-2 xl:col-span-4">No float is set for this shop, so expenses are not accepted yet.</p> : null}
    </form>
  );
}

/** Finance only: set the float, record cash issued from the till, post a correction. */
export function FinanceForms({ code }: { code: string }) {
  return (
    <>
      <form action={setPettyFloat} className={FORM}>
        <p className="text-sm font-medium sm:col-span-2 xl:col-span-4">Set the standard float</p>
        <input type="hidden" name="store" value={code} />
        <Field label="Float (Rs)">
          <Input name="float" inputMode="numeric" required placeholder="e.g. 10000" />
        </Field>
        <div className="flex items-end sm:col-span-1 xl:col-span-1">
          <Button type="submit">Set float</Button>
        </div>
        <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-2">The float is the reference for the 30% low-balance trigger. It creates no money entry.</p>
      </form>

      <form action={addPettyTopup} className={FORM}>
        <p className="text-sm font-medium sm:col-span-2 xl:col-span-4">Cash issued from the till to the petty box</p>
        <input type="hidden" name="store" value={code} />
        <Field label="Amount (Rs)">
          <Input name="amount" inputMode="numeric" required placeholder="e.g. 10000" />
        </Field>
        <Field label="Note (optional)">
          <Input name="description" maxLength={120} placeholder="Cash issued from till" />
        </Field>
        <div className="flex items-end">
          <Button type="submit">Record top-up</Button>
        </div>
      </form>

      <form action={addPettyCorrection} className={FORM}>
        <p className="text-sm font-medium sm:col-span-2 xl:col-span-4">Correction (a fix for a mistake, never an edit)</p>
        <input type="hidden" name="store" value={code} />
        <Field label="Change (Rs, use − for less)">
          <Input name="delta" inputMode="numeric" required placeholder="e.g. -300 or 300" />
        </Field>
        <Field label="Why">
          <Input name="description" required maxLength={120} placeholder="What was wrong" />
        </Field>
        <div className="flex items-end">
          <Button type="submit">Post correction</Button>
        </div>
      </form>
    </>
  );
}
