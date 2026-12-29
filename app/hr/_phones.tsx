// HR > Phones: the one phone each person checks in with. A new phone waits here; approving it stops the person's others.
// The highest logins also sign in with these keys: an answer here never changes that. No pay is on this page, because
// the systems coordinator opens it too.
import type { StaffPasskey } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { box } from "@/components/hr/people-ui";
import { person } from "@/lib/access";
import { decidePhoneAction } from "@/lib/actions/staff";
import { samePerson } from "@/lib/powers";
import { allPasskeys, checkInPhone, signsInWithKeys } from "@/lib/services/staff-passkeys";
import { cn } from "@/lib/utils";

const ERRORS: Record<string, string> = {
  "phone-who": "HR or the systems coordinator approves phones.",
  "phone-own": "You cannot approve your own phone. Ask the systems coordinator or HR.",
  "phone-gone": "That phone was removed in the meantime.",
  busy: "Someone else was saving at the same moment. Try again.",
};
const OKS: Record<string, string> = {
  "phone-ok": "Approved. It is the only phone that checks this person in now.",
  "phone-off": "That phone does not check in any more.",
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

export async function Phones({ me, decide, e, ok }: { me: string; decide: boolean; e?: string; ok?: string }) {
  const doc = await allPasskeys();
  const people = Object.entries(doc)
    .map(([email, keys]) => ({ email, keys, name: person(email)?.name || email, state: checkInPhone(keys).state, signs: signsInWithKeys(email) }))
    .sort((a, b) => Number(b.keys.some((k) => !k.checkin || k.checkin === "waiting")) - Number(a.keys.some((k) => !k.checkin || k.checkin === "waiting")) || a.name.localeCompare(b.name));
  const waiting = people.filter((p) => p.keys.some((k) => !k.checkin || k.checkin === "waiting")).length;
  const sharing = (email: string, k: StaffPasskey) => (k.device_id ? people.filter((p) => p.email !== email && p.keys.some((x) => x.device_id === k.device_id)).map((p) => p.name) : []);

  return (
    <div className="mt-4 grid gap-4">
      {e && ERRORS[e] ? <p className={cn(box, "p-4 text-sm text-destructive")}>{ERRORS[e]}</p> : null}
      {ok && OKS[ok] ? <p className={cn(box, "p-4 text-sm")}>{OKS[ok]}</p> : null}
      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">{waiting} {waiting === 1 ? "person has" : "people have"} a phone waiting</h2>
        <p className="mt-1 text-xs text-muted-foreground">Each person checks in with one phone. Ask the person before you approve: is this phone theirs? Approving one stops their others; nothing is deleted.</p>
        {people.length ? (
          <Table className="mt-2">
            <TableHeader>
              <TableRow><TableHead>Person</TableHead><TableHead>Phone</TableHead><TableHead>Added</TableHead><TableHead>Checks in</TableHead>{decide ? <TableHead /> : null}</TableRow>
            </TableHeader>
            <TableBody>
              {people.flatMap((p) =>
                p.keys.map((k, n) => {
                  const same = sharing(p.email, k);
                  const own = samePerson(me, p.email);
                  return (
                    <TableRow key={k.id} className="align-top">
                      <TableCell className="font-medium">{n ? null : p.name}{!n && p.state === "pick" ? <span className="block text-xs font-normal text-amber-700">Several phones: pick the one to keep</span> : null}{!n && p.signs ? <span className="block text-xs font-normal text-muted-foreground">Also signs in with these; that does not change here</span> : null}</TableCell>
                      <TableCell>{k.device}{same.length ? <span className="block text-xs text-destructive">Same phone as {same.join(", ")}</span> : null}</TableCell>
                      <TableCell>{day(k.added_at)}{k.used_at ? <span className="block text-xs text-muted-foreground">last used {day(k.used_at)}</span> : null}</TableCell>
                      <TableCell>
                        <Badge variant={k.checkin === "ok" ? "default" : k.checkin === "off" ? "outline" : "secondary"}>{k.checkin === "ok" ? "Yes" : k.checkin === "off" ? "No" : "Waiting"}</Badge>
                        {k.decided_by ? <span className="mt-1 block text-xs text-muted-foreground">{person(k.decided_by)?.name || k.decided_by}{k.decided_at ? `, ${day(k.decided_at)}` : ""}</span> : null}
                      </TableCell>
                      {decide ? (
                        <TableCell>
                          {own ? <span className="text-xs text-muted-foreground">Yours: someone else decides</span> : (
                            <form action={decidePhoneAction} className="flex gap-2">
                              <input type="hidden" name="email" value={p.email} />
                              <input type="hidden" name="id" value={k.id} />
                              {k.checkin !== "ok" ? <Button type="submit" size="sm" name="decision" value="approve">{k.checkin === "off" ? "Use this one" : "Approve"}</Button> : null}
                              {k.checkin !== "off" ? <Button type="submit" size="sm" variant="outline" name="decision" value="stop">{k.checkin === "ok" ? "Stop" : "Decline"}</Button> : null}
                            </form>
                          )}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                }),
              )}
            </TableBody>
          </Table>
        ) : <p className="mt-2 text-sm text-muted-foreground">Nobody has added a phone yet. People add theirs on My profile &gt; Check in.</p>}
      </section>
    </div>
  );
}
