import { createShopRequest, updateShopRequest } from "@/lib/actions/requests";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

/** A label with its control underneath. */
const FIELD = "flex-col items-stretch gap-1 leading-normal font-normal";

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
    <Alert variant={tone === "red" ? "error" : "success"} className="mt-3 px-3">
      <AlertDescription className="text-inherit">{text}</AlertDescription>
    </Alert>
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
    <form action={createShopRequest} className="mt-4">
      <Card>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <p className="text-sm font-medium sm:col-span-2">New request</p>
          {lockedCode ? (
            <input type="hidden" name="store" value={lockedCode} />
          ) : (
            <Label className={FIELD}>
              Shop
              <NativeSelect name="store" required className="w-full" defaultValue={defaultCode}>
                {shops.map((shop) => (
                  <NativeSelectOption key={shop.code} value={shop.code}>{shop.name}</NativeSelectOption>
                ))}
              </NativeSelect>
            </Label>
          )}
          <Label className={FIELD}>
            What kind
            <NativeSelect name="category" required className="w-full" defaultValue="">
              <NativeSelectOption value="" disabled>Choose</NativeSelectOption>
              {categories.map(([id, label]) => (
                <NativeSelectOption key={id} value={id}>{label}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Label>
          <Label className={`${FIELD} sm:col-span-2`}>
            What is needed or broken
            <Input name="item" required minLength={3} maxLength={120} placeholder="e.g. Two tube lights out in the fitting room" />
          </Label>
          <Label className={FIELD}>
            Quantity (optional)
            <Input name="qty" inputMode="numeric" placeholder="e.g. 200" />
          </Label>
          <Label className={FIELD}>
            How urgent
            <NativeSelect name="priority" className="w-full" defaultValue="normal">
              <NativeSelectOption value="urgent">Urgent (fix in 1 day)</NativeSelectOption>
              <NativeSelectOption value="normal">Normal (3 days)</NativeSelectOption>
              <NativeSelectOption value="low">Low (7 days)</NativeSelectOption>
            </NativeSelect>
          </Label>
          <Label className={`${FIELD} sm:col-span-2`}>
            More detail (optional)
            <Textarea name="description" rows={2} maxLength={400} className="field-sizing-fixed" placeholder="Where in the shop, what you tried, anything the desk should know" />
          </Label>
          <div className="sm:col-span-2">
            <Button type="submit" size="sm">Send request</Button>
          </div>
        </CardContent>
      </Card>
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
    <form action={updateShopRequest} className="mt-4">
      <Card>
        <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {back ? <input type="hidden" name="back" value={back} /> : null}
          <p className="text-sm font-medium sm:col-span-2 xl:col-span-3">Act on a request</p>
          <Label className={`${FIELD} sm:col-span-2 xl:col-span-3`}>
            Request
            <NativeSelect name="id" required className="w-full" defaultValue="">
              <NativeSelectOption value="" disabled>Choose an open request</NativeSelectOption>
              {options.map((opt) => (
                <NativeSelectOption key={opt.id} value={opt.id}>{opt.label}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Label>
          <Label className={FIELD}>
            What to do
            <NativeSelect name="action" required className="w-full" defaultValue="assign">
              <NativeSelectOption value="assign">Assign to someone (uses name and due date)</NativeSelectOption>
              <NativeSelectOption value="done">Mark done (uses cost)</NativeSelectOption>
              <NativeSelectOption value="reject">Not approved (uses note)</NativeSelectOption>
              <NativeSelectOption value="cancel">Cancel (uses note, optional)</NativeSelectOption>
            </NativeSelect>
          </Label>
          <Label className={FIELD}>
            Assigned to
            <Input name="assignee" maxLength={60} placeholder="Name of the person" />
          </Label>
          <Label className={FIELD}>
            Due date
            <Input name="due" type="date" />
          </Label>
          <Label className={FIELD}>
            Cost in Rs (when done)
            <Input name="cost" inputMode="numeric" placeholder="0" />
          </Label>
          <Label className={`${FIELD} sm:col-span-2 xl:col-span-3`}>
            Note (for not approved or cancelled)
            <Input name="note" maxLength={300} placeholder="Why it is declined or cancelled" />
          </Label>
          <div className="sm:col-span-2 xl:col-span-3">
            <Button type="submit" size="sm">Save</Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
