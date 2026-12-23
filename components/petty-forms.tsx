"use client";

import { Info } from "@/components/info";
import { PETTY_MESSAGES, REWARD_CATEGORY } from "@/lib/constants";
import { useState, type ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ExpenseCategory, SaveButton, SlipField } from "@/components/cash-forms";
import { addPettyExpense, setPettyFloat } from "@/lib/actions/petty-cash";

/** The result of the last save, from the ?e= flag the action redirects with. */
export function PettyNotice({ flag }: { flag: string | undefined }) {
  const hit = flag ? PETTY_MESSAGES[flag] : undefined;
  if (!hit) return null;
  const [tone, text] = hit;
  return (
    <Alert variant={tone === "red" ? "error" : "success"} className="mt-3">
      <AlertDescription className="text-inherit">{text}</AlertDescription>
    </Alert>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <Label className="grid content-start gap-1 leading-normal font-normal">{label}{children}</Label>;
}

/**
 * Expense from the petty box, saved in the shop's cash book (the same entry as "Expense from the petty box" on the Cash
 * page). Shown to everyone who may see the shop. Staff till rewards are recorded here too, with the bill number.
 */
export function ExpenseForm({ code, today }: { code: string; today: string }) {
  const [category, setCategory] = useState("");
  const reward = category === REWARD_CATEGORY.code;
  return (
    <form action={addPettyExpense} className="mt-3">
      <Card>
        <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <p className="text-sm font-medium sm:col-span-2 xl:col-span-4">Record an expense from the petty box</p>
          <input type="hidden" name="store" value={code} />
          <Field label="Day it is for">
            <Input name="date" type="date" required max={today} defaultValue={today} />
          </Field>
          <ExpenseCategory value={category} onChange={setCategory} />
          {reward ? (
            <>
              <Field label="Bill no. of the purchase">
                <Input name="bill" required maxLength={40} placeholder="e.g. SMDT-051226-0007" />
              </Field>
              <p className="text-sm text-muted-foreground"><Info label="How this works">The amount is the reward the till says this purchase earned, less anything already paid on its bills.</Info></p>
            </>
          ) : (
            <>
              <Field label="What for">
                <Input name="what" required maxLength={80} placeholder="e.g. Water bottles" />
              </Field>
              <Field label="Amount (Rs)">
                <Input name="amount" inputMode="numeric" required placeholder="e.g. 850" />
              </Field>
              <Field label="Invoice no. (if any)">
                <Input name="invoice" maxLength={40} />
              </Field>
              <Field label="Bill no. (if any)">
                <Input name="bill" maxLength={40} />
              </Field>
            </>
          )}
          {reward ? <SlipField key="reward" required label="Photo of the bill (required)" /> : <SlipField key="other" label="Photo of the receipt (optional)" />}
          <Label className="leading-normal font-normal text-muted-foreground sm:col-span-2">
            <Checkbox name="ack" value="1" />
            Save anyway (only after a warning: this is a second, separate expense)
          </Label>
          <div className="flex items-end">
            <SaveButton>Save expense</SaveButton>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

/**
 * The standard float for a shop: the reference for the low-balance warning. It is not money and it does not gate
 * expenses. Shown to finance, the owner, senior managers and the area or regional manager of the shop.
 */
export function FloatForm({ code, current, setBy, setAt }: { code: string; current: number; setBy: string; setAt: string }) {
  return (
    <form action={setPettyFloat} className="mt-3">
      <Card>
        <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <p className="text-sm font-medium sm:col-span-2 xl:col-span-4">Set the standard float for this shop</p>
          <input type="hidden" name="store" value={code} />
          <Field label="Float (Rs)">
            <Input name="float" inputMode="numeric" required placeholder="e.g. 10000" defaultValue={current > 0 ? String(current) : ""} />
          </Field>
          <div className="flex items-end sm:col-span-1 xl:col-span-1">
            <SaveButton>{current > 0 ? "Change float" : "Set float"}</SaveButton>
          </div>
          <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-2">{current > 0 ? `Now Rs ${current.toLocaleString("en-PK")}${setBy ? `, set by ${setBy}` : ""}${setAt ? ` on ${setAt}` : ""}. ` : "No float is set yet. "}The float is how much cash the box should hold. <Info>The page warns when the box falls low against it. It creates no money entry, and expenses are recorded with or without it.</Info></p>
        </CardContent>
      </Card>
    </form>
  );
}
