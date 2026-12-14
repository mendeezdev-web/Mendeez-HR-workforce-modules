import { Info } from "@/components/info";
import { ROSTER_FORM_SELECT } from "@/lib/constants";
import { saveRoster } from "@/lib/actions/roster";
import { Button } from "@/components/ui/button";

/** Messages after a roster save, from the ?saved / ?e flags the action redirects with. */
export function RosterNotice({ flag }: { flag: string | undefined }) {
  if (!flag) return null;
  const messages: Record<string, [string, string]> = {
    saved: ["emerald", "Placements saved. Commission and the outlet reports use them from now on."],
    "1": ["red", "Something in the form was not valid. Nothing was saved."],
    "2": ["red", "Could not read or save the roster. Nothing was saved. Try again in a minute."],
    mgr: ["red", "Someone is marked manager but not placed at a shop. Nothing was saved."],
    two: ["red", "A shop can have only one manager. Nothing was saved."],
    locked: ["red", "This month is locked for you, so nothing was saved. After the 5th only head office can change the current month, and only an admin can change a past month."],
    area: ["red", "You can only place people at the shops in your area. Nothing was saved."],
    twice: ["red", "Someone would be at two shops this month. A person can only be at one shop. Nothing was saved."],
    elsewhere: ["red", "Someone you placed is already at a shop outside your area this month. Ask the area manager or head office to move them. Nothing was saved."],
  };
  const hit = messages[flag];
  if (!hit) return null;
  const [tone, text] = hit;
  return <p className={`mt-3 rounded-md px-3 py-2 text-sm ${tone === "red" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>{text}</p>;
}

/**
 * Places every person on the roster for one month. Each row takes a shop (or none) and an optional manager tick.
 * Saving replaces the whole month, so every person is sent, not only the ones changed.
 */
export function RosterForm({
  month,
  shops,
  people,
}: {
  month: string;
  shops: { code: string; name: string }[];
  people: { code: string; name: string; shop: string; manager: boolean }[];
}) {
  if (!people.length) return null;
  return (
    <form action={saveRoster} className="mt-6 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <input type="hidden" name="month" value={month} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Placements for {month}</p>
        <Button type="submit" size="sm">Save placements</Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground"><Info label="How this works">Pick a shop for each person, or leave it on “Not placed”. Tick Manager for the shop manager. A shop can have one manager.</Info></p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-3 font-normal">Person</th>
              <th className="py-1 pr-3 font-normal">Shop</th>
              <th className="py-1 font-normal">Manager</th>
            </tr>
          </thead>
          <tbody>
            {people.map((person) => (
              <tr key={person.code} className="border-t">
                <td className="py-1.5 pr-3">{person.name || person.code} <span className="text-xs text-muted-foreground">{person.code}</span></td>
                <td className="py-1.5 pr-3">
                  <select name={`place_${person.code}`} defaultValue={person.shop} className={ROSTER_FORM_SELECT}>
                    <option value="">Not placed</option>
                    {shops.map((shop) => (
                      <option key={shop.code} value={shop.code}>{shop.name}</option>
                    ))}
                  </select>
                </td>
                <td className="py-1.5">
                  <input type="checkbox" name={`mgr_${person.code}`} defaultChecked={person.manager} className="size-4" aria-label={`${person.name || person.code} is manager`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </form>
  );
}
