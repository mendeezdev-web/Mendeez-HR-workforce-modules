import { addTransportTrip, removeTransportTrip } from "@/lib/actions/transport";
import { TRIP_KINDS } from "@/lib/transport-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pktToday } from "@/lib/services/dates";

const SELECT = "rounded-md border bg-background px-2 py-1.5 text-sm";

/** Messages after a trip save or removal, from the ?saved / ?e flags the actions redirect with. */
export function TransportNotice({ flag }: { flag: string | undefined }) {
  if (!flag) return null;
  const messages: Record<string, [string, string]> = {
    saved: ["emerald", "Saved."],
    "1": ["red", "Check the form. Something was missing or not valid."],
    "2": ["red", "Could not save. Try again in a minute."],
    reason: ["red", "Say why the trip is being removed."],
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
        <select name="kind" required className={SELECT} defaultValue="shop">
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
