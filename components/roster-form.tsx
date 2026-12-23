import { Info } from "@/components/info";
import { saveRoster } from "@/lib/actions/roster";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const HEAD = "h-auto py-1 pr-3 pl-0 text-sm font-normal tracking-normal";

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
  return (
    <Alert variant={tone === "red" ? "error" : "success"} className="mt-3 px-3">
      <AlertDescription className="text-inherit">{text}</AlertDescription>
    </Alert>
  );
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
    <form action={saveRoster} className="mt-6">
      <Card>
        <CardContent>
          <input type="hidden" name="month" value={month} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Placements for {month}</p>
            <Button type="submit" size="sm">Save placements</Button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground"><Info label="How this works">Pick a shop for each person, or leave it on “Not placed”. Tick Manager for the shop manager. A shop can have one manager.</Info></p>
          <div className="mt-3">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={HEAD}>Person</TableHead>
                  <TableHead className={HEAD}>Shop</TableHead>
                  <TableHead className={`${HEAD} pr-0`}>Manager</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {people.map((person) => (
                  <TableRow key={person.code}>
                    <TableCell className="py-1.5 pr-3 pl-0">{person.name || person.code} <span className="text-xs text-muted-foreground">{person.code}</span></TableCell>
                    <TableCell className="py-1.5 pr-3 pl-0">
                      <NativeSelect size="sm" name={`place_${person.code}`} defaultValue={person.shop}>
                        <NativeSelectOption value="">Not placed</NativeSelectOption>
                        {shops.map((shop) => (
                          <NativeSelectOption key={shop.code} value={shop.code}>{shop.name}</NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell className="px-0 py-1.5">
                      {/* drawn again when the month or the saved tick changes */}
                      <Checkbox key={`${month}-${person.manager}`} name={`mgr_${person.code}`} defaultChecked={person.manager} aria-label={`${person.name || person.code} is manager`} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
