import { Info } from "@/components/info";
import { FormBusy } from "@/components/form-busy";
import { BILL_LINE_ROWS, RATE_ROWS, SELECT_SM, TRIP_KINDS } from "@/lib/constants";
import type { BillDoc } from "@/lib/types";
import { addTransportBill, addTransportTrip, removeTransportTrip, setBillStatus, setRateCard, updateTransportBill } from "@/lib/actions/transport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pktToday } from "@/lib/services/dates";

/** Messages after a trip, bill or rate card save, from the ?saved / ?e flags the actions redirect with. The bill and rate
 *  messages come from the check that refused the form, passed as `message`. */
export function TransportNotice({ flag, message }: { flag: string | undefined; message?: string }) {
  if (!flag) return null;
  const messages: Record<string, [string, string]> = {
    saved: ["emerald", "Saved."],
    "1": ["red", "Check the form. Something was missing or not valid."],
    "2": ["red", "Could not save. Try again in a minute."],
    reason: ["red", "Say why the trip is being removed."],
    changed: ["red", "Someone changed the rate card while you were editing. Nothing was saved. Reload and check the rates."],
    bill: ["red", message || "Check the bill. Nothing was saved."],
    status: ["red", message || "Nothing was changed."],
    rates: ["red", message || "Check the rate card. Nothing was saved."],
  };
  const hit = messages[flag];
  if (!hit) return null;
  const [tone, text] = hit;
  return <p className={`mt-3 rounded-md px-3 py-2 text-sm ${tone === "red" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>{text}</p>;
}

/** Logs one trip the transporter made. */
export function TripForm() {
  return (
    <form action={addTransportTrip} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2 xl:grid-cols-4">
      <p className="text-sm font-medium sm:col-span-2 xl:col-span-4">Log a trip</p>
      <label className="flex flex-col gap-1 text-sm">
        Date
        <Input name="date" type="date" required max={pktToday()} defaultValue={pktToday()} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Kind of trip
        <select name="kind" required className={SELECT_SM} defaultValue="shop">
          {TRIP_KINDS.map((k) => (
            <option key={k.id} value={k.id}>{k.label}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Picked up from
        <Input name="pickup" required maxLength={80} placeholder="e.g. Warehouse" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Going to
        <Input name="destination" required maxLength={80} placeholder="e.g. Atrium Mall" />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        What is being moved
        <Input name="goods" required maxLength={160} placeholder="e.g. 40 cartons of shirts" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Gate pass or reference (optional)
        <Input name="gp_ref" maxLength={40} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Charged in Rs
        <Input name="charges" inputMode="numeric" placeholder="0" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Vehicle (optional)
        <Input name="vehicle" maxLength={60} />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2 xl:col-span-4">
        Remarks (optional)
        <Input name="remarks" maxLength={160} />
      </label>
      <div className="sm:col-span-2 xl:col-span-4">
        <Button type="submit" size="sm">Log trip</Button>
      </div>
    </form>
  );
}

/** Removes a logged trip by its number. The trip is kept in the log, marked removed, with the reason. */
export function RemoveTripForm() {
  return (
    <form action={removeTransportTrip} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2">
      <p className="text-sm font-medium sm:col-span-2">Remove a logged trip</p>
      <label className="flex flex-col gap-1 text-sm">
        Trip number (from the Logged trips list)
        <Input name="id" required inputMode="numeric" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Why it is removed
        <Input name="reason" required maxLength={160} />
      </label>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" variant="outline">Remove trip</Button>
      </div>
    </form>
  );
}

/** The agreed rate per destination. Saving replaces the whole card; emptying a row removes that destination. */
export function RateCardForm({ rates }: { rates: { destination: string; rate: number }[] }) {
  return (
    <form action={setRateCard} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-sm font-medium">Rate card</p>
      <p className="text-sm text-muted-foreground"><Info label="How this works">One row per destination, in whole rupees. A blank row removes that destination.</Info></p>
      <div className="grid gap-2 sm:grid-cols-2">
        {Array.from({ length: RATE_ROWS }, (_, i) => (
          <div key={i} className="grid grid-cols-[1fr_8rem] gap-2">
            <Input name={`rate_dest.${i}`} maxLength={80} placeholder="Destination" aria-label={`Destination ${i + 1}`} defaultValue={rates[i]?.destination ?? ""} />
            <Input name={`rate_amount.${i}`} inputMode="numeric" placeholder="Rs" aria-label={`Rate ${i + 1}`} defaultValue={rates[i] ? String(rates[i].rate) : ""} />
          </div>
        ))}
      </div>
      <div>
        <Button type="submit" size="sm">Save rate card</Button>
      </div>
    </form>
  );
}

/** One vendor bill. Each line is one trip: its date, the destination or the gate pass, and the amount the bill charges. */
/** The bill form. Empty to record a new bill; pass `bill` to edit one (a paid bill is not shown here). */
export function BillForm({ bill }: { bill?: BillDoc }) {
  const lines = bill ? bill.lines.map((l) => ({ date: String(l.date ?? ""), ref: String(l.ref ?? ""), destination: String(l.destination ?? ""), amount: String(l.amount ?? ""), note: String(l.note ?? "") })) : [];
  const at = (i: number) => lines[i] ?? { date: "", ref: "", destination: "", amount: "", note: "" };
  return (
    <form action={bill ? updateTransportBill : addTransportBill} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      {bill ? <input type="hidden" name="id" value={bill.id} /> : null}
      <p className="text-sm font-medium">{bill ? `Edit the bill from ${bill.vendor || "the transporter"} · ${bill.bill_no || "no number"}` : "Record a vendor bill"}</p>
      {bill ? <p className="text-sm text-muted-foreground">Saving sends the bill back to draft, so it is checked again.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          Month the bill covers (YYYY-MM)
          <Input name="month" required maxLength={7} defaultValue={bill ? bill.month : pktToday().slice(0, 7)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Transporter
          <Input name="vendor" required maxLength={80} defaultValue={bill?.vendor ?? ""} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Bill number
          <Input name="bill_no" required maxLength={60} defaultValue={bill?.bill_no ?? ""} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Bill date (optional)
          <Input name="bill_date" type="date" defaultValue={bill?.bill_date ?? ""} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Bill total in Rs
          <Input name="total" required inputMode="numeric" defaultValue={bill ? String(bill.total) : ""} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Note (optional)
          <Input name="note" maxLength={300} defaultValue={bill?.note ?? ""} />
        </label>
      </div>
      <div className="grid gap-2">
        <p className="text-sm text-muted-foreground"><Info label="How this works">Lines: fill the date, then the destination or the gate pass, and the amount. Blank rows are skipped.</Info></p>
        {Array.from({ length: BILL_LINE_ROWS }, (_, i) => {
          const row = at(i);
          return (
            <div key={i} className="grid gap-2 sm:grid-cols-[9rem_1fr_1fr_8rem_1fr]">
              <Input type="date" name={`line_date.${i}`} defaultValue={row.date} aria-label={`Line ${i + 1} date`} />
              <Input name={`line_ref.${i}`} maxLength={40} defaultValue={row.ref} placeholder="Gate pass" aria-label={`Line ${i + 1} gate pass`} />
              <Input name={`line_destination.${i}`} maxLength={80} defaultValue={row.destination} placeholder="Destination" aria-label={`Line ${i + 1} destination`} />
              <Input name={`line_amount.${i}`} inputMode="numeric" defaultValue={row.amount} placeholder="Rs" aria-label={`Line ${i + 1} amount`} />
              <Input name={`line_note.${i}`} maxLength={200} defaultValue={row.note} placeholder="Note" aria-label={`Line ${i + 1} note`} />
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm">{bill ? "Save changes" : "Save bill"}</Button>
        {bill ? <a href="/warehouse/transport?view=bill" className="self-center text-sm underline">Cancel</a> : null}
      </div>
    </form>
  );
}

/**
 * Verify, dispute, mark paid and edit, shown per bill. The page passes what this login may do. On the finance screen
 * (back="finance") the forms return there for `month`, and the edit link is left out: editing is the warehouse's.
 * Marking paid asks for the payment: date, amount (the payable figure is filled in) and the bank reference.
 */
export function BillActions({
  bill,
  canPay,
  canDispute,
  back,
  month,
  payable,
}: {
  bill: { id: string; status: string };
  canPay: boolean;
  canDispute: boolean;
  back?: "finance";
  month?: string;
  payable?: number;
}) {
  const btn = "rounded-md border px-2 py-1 text-xs hover:bg-muted";
  const field = "rounded-md border bg-background px-2 py-1 text-xs";
  const canVerify = canPay && (bill.status === "draft" || bill.status === "disputed");
  const canPaid = canPay && bill.status === "verified";
  const canDisputeNow = canDispute && (bill.status === "draft" || bill.status === "verified");
  const canEdit = !back && bill.status !== "paid";
  if (!canVerify && !canPaid && !canDisputeNow && !canEdit) return <span className="text-xs text-muted-foreground">{bill.status === "paid" ? "Locked" : "—"}</span>;
  const hidden = (status: string) => (
    <>
      <input type="hidden" name="id" value={bill.id} />
      <input type="hidden" name="status" value={status} />
      {back ? <input type="hidden" name="back" value={back} /> : null}
      {back && month ? <input type="hidden" name="month" value={month} /> : null}
    </>
  );
  return (
    <div className="flex flex-col items-start gap-2">
      {canVerify ? (
        <form action={setBillStatus}>{hidden("verified")}<button type="submit" className={btn}>Verify<FormBusy /></button></form>
      ) : null}
      {canPaid ? (
        <form action={setBillStatus} className="flex flex-wrap items-center gap-1">
          {hidden("paid")}
          <input type="date" name="paid_on" required defaultValue={pktToday()} max={pktToday()} aria-label="Paid on" className={field} />
          <input name="amount" required inputMode="numeric" pattern="[0-9,]{1,9}" defaultValue={payable != null ? String(payable) : ""} placeholder="Amount paid" aria-label="Amount paid (Rs)" className={`w-28 ${field}`} />
          <input name="ref" maxLength={60} placeholder="Bank reference" aria-label="Bank reference or cheque number" className={`w-32 ${field}`} />
          <button type="submit" className={btn}>Mark paid<FormBusy /></button>
        </form>
      ) : null}
      {canDisputeNow ? (
        <form action={setBillStatus} className="flex flex-wrap gap-1">
          {hidden("disputed")}
          <input name="note" required maxLength={300} placeholder="What is disputed" aria-label="What is disputed" className={`w-48 ${field}`} />
          <button type="submit" className={btn}>Dispute<FormBusy /></button>
        </form>
      ) : null}
      {canEdit ? <a href={`/warehouse/transport?view=bill&edit=${bill.id}`} className={btn}>Edit</a> : null}
    </div>
  );
}
