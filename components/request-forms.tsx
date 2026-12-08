import { createShopRequest, updateShopRequest } from "@/lib/actions/requests";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const SELECT = "rounded-md border bg-background px-2 py-1.5 text-sm";

/** Messages shown after a save, from the ?sent / ?saved / ?e query flags the actions redirect with. */
export function RequestMessage({ flag }: { flag: string | undefined }) {
  if (!flag) return null;
  const messages: Record<string, [string, string]> = {
    sent: ["emerald", "Request sent. It is in the list below."],
    saved: ["emerald", "Saved."],
    "1": ["red", "Check the form. Something was missing or not valid."],
    "2": ["red", "Could not save. Try again in a minute."],
    owner: ["red", "Only the people who run the desk can change a request."],
    closed: ["red", "That request is already finished."],
    assignee: ["red", "Name the person it is assigned to."],
    due: ["red", "The due date must be a date."],
    cost: ["red", "The cost must be a number of rupees."],
    note: ["red", "Add a short note for this."],
  };
  const hit = messages[flag];
  if (!hit) return null;
  const [tone, text] = hit;
  return (
    <p className={`mt-3 rounded-md px-3 py-2 text-sm ${tone === "red" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>{text}</p>
  );
}

/** A shop sends a new request. The fields are shown; the server checks which shop is allowed and the rest. */
export function NewShopRequestForm({
  shops,
  lockedCode,
  defaultCode,
  categories,
}: {
  shops: { code: string; name: string }[];
  lockedCode: string | null;
  defaultCode: string;
  categories: [string, string][];
}) {
  return (
    <form action={createShopRequest} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2">
      <p className="text-sm font-medium sm:col-span-2">New request</p>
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
        What kind
        <select name="category" required className={SELECT} defaultValue="">
          <option value="" disabled>Choose</option>
          {categories.map(([id, label]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        What is needed or broken
        <Input name="item" required minLength={3} maxLength={120} placeholder="e.g. Two tube lights out in the fitting room" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Quantity (optional)
        <Input name="qty" inputMode="numeric" placeholder="e.g. 200" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        How urgent
        <select name="priority" className={SELECT} defaultValue="normal">
          <option value="urgent">Urgent (fix in 1 day)</option>
          <option value="normal">Normal (3 days)</option>
          <option value="low">Low (7 days)</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        More detail (optional)
        <Textarea name="description" rows={2} maxLength={400} placeholder="Where in the shop, what you tried, anything the desk should know" />
      </label>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm">Send request</Button>
      </div>
    </form>
  );
}

/**
 * The desk owners act on an open request. One form: the action chosen decides which of the other fields are used.
 * Fields not used by the action are ignored by the server.
 */
export function OwnerRequestForm({ options, back }: { options: { id: string; label: string }[]; back?: "/admin-desk" }) {
  if (!options.length) {
    return <p className="mt-4 text-sm text-muted-foreground">No open requests to act on.</p>;
  }
  return (
    <form action={updateShopRequest} className="mt-4 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2 xl:grid-cols-3">
      {back ? <input type="hidden" name="back" value={back} /> : null}
      <p className="text-sm font-medium sm:col-span-2 xl:col-span-3">Act on a request</p>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2 xl:col-span-3">
        Request
        <select name="id" required className={SELECT} defaultValue="">
          <option value="" disabled>Choose an open request</option>
          {options.map((opt) => (
            <option key={opt.id} value={opt.id}>{opt.label}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        What to do
        <select name="action" required className={SELECT} defaultValue="assign">
          <option value="assign">Assign to someone (uses name and due date)</option>
          <option value="done">Mark done (uses cost)</option>
          <option value="reject">Not approved (uses note)</option>
          <option value="cancel">Cancel (uses note, optional)</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Assigned to
        <Input name="assignee" maxLength={60} placeholder="Name of the person" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Due date
        <Input name="due" type="date" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Cost in Rs (when done)
        <Input name="cost" inputMode="numeric" placeholder="0" />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2 xl:col-span-3">
        Note (for not approved or cancelled)
        <Input name="note" maxLength={300} placeholder="Why it is declined or cancelled" />
      </label>
      <div className="sm:col-span-2 xl:col-span-3">
        <Button type="submit" size="sm">Save</Button>
      </div>
    </form>
  );
}
