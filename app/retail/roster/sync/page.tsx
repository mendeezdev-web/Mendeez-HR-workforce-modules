import { Info } from "@/components/info";
import { NOTICES, SHOPS, SYNC_STATUS } from "@/lib/constants";
import type { PersonChange } from "@/lib/types";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ReadMore } from "@/components/read-more";
import { syncRosterFromOldApp } from "@/lib/actions/roster";
import { canOpen, person as personOf, requireModule } from "@/lib/access";
import { rosterPowers } from "@/lib/roster-rules";
import { scopedCodes } from "@/lib/access-shops";
import { getRetailRoster, monthLabel } from "@/lib/live/retail-roster";
import { getRosterSync } from "@/lib/live/roster-sync";

export const dynamic = "force-dynamic";

/** "Saved 4 Dec 2026 15:37" from a Pakistan-time "YYYY-MM-DD HH:MM[:SS]" stamp. */
function stampLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return stamp || "an unknown time";
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return stamp.slice(11, 16) ? `${label} ${stamp.slice(11, 16)}` : label;
}

export default async function RosterSyncPage({ searchParams }: { searchParams: Promise<{ done?: string; e?: string }> }) {
  const email = await requireModule("retail");
  // Syncing rewrites whole months for every shop, so it is for the roster editors (Asher, Ata) only, like the placements form.
  if (await scopedCodes(email)) redirect("/retail/roster");
  if (!rosterPowers(personOf(email)?.role, canOpen(email, "ceo"), email).canEdit) redirect("/retail/roster");
  const query = await searchParams;
  const [sync, roster] = await Promise.all([getRosterSync(), getRetailRoster().catch(() => null)]);

  const names = new Map<string, string>();
  for (const shop of roster?.shops || []) {
    if (shop.manager) names.set(shop.manager.code, shop.manager.name);
    for (const seller of shop.sellers) names.set(seller.code, seller.name);
  }
  for (const person of roster?.unassigned || []) names.set(person.code, person.name);
  const shopName = new Map<string, string>(SHOPS.map((s) => [s.code, s.name]));
  const shop = (code: string) => (code ? shopName.get(code) || code : "no shop");
  const person = (code: string) => (names.get(code) ? `${names.get(code)} (${code})` : code);
  const role = (manager: boolean) => (manager ? " as manager" : "");
  const describe = (p: PersonChange) =>
    p.from === p.to
      ? `${person(p.code)}: ${p.toManager ? "becomes manager" : "no longer manager"} at ${shop(p.to)}`
      : `${person(p.code)}: ${shop(p.from)}${role(p.fromManager)} → ${shop(p.to)}${role(p.toManager)}`;

  const done = (query.done || "").split(",").filter((m) => /^\d{4}-\d{2}$/.test(m));
  const notice = query.e ? NOTICES[query.e] : "";
  const pending = sync.ok ? sync.months.filter((d) => d.status === "new" || d.status === "changed") : [];

  return (
    <Shell title="Sync roster from the old app" email={email}>
      <p className="mt-3 text-sm">
        <Link href="/retail/roster" className="underline underline-offset-2">
          Back to the roster
        </Link>
      </p>
      <ReadMore
        text="The roster is still edited in the old app. This page reads the old app's saved roster from GitHub and shows each month where it differs from mendeez-live. Tick the months to copy and press Sync. Each ticked month replaces mendeez-live's month as a whole, and commission uses it straight away. Nothing is written to the old app."
        lines={3}
        className="mt-3 text-sm text-muted-foreground"
      />

      {done.length ? (
        <Alert variant="success" className="mt-4">
          <AlertDescription className="text-inherit">Synced {done.map(monthLabel).join(", ")}. Commission uses the new placements from now on.</AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <Alert variant="error" className="mt-4">
          <AlertDescription className="text-inherit">{notice}</AlertDescription>
        </Alert>
      ) : null}

      {!sync.ok ? (
        <Card className="mt-4">
          <CardContent>
            <ReadMore text={sync.error} lines={3} />
          </CardContent>
        </Card>
      ) : (
        <form action={syncRosterFromOldApp} className="mt-4">
          {!pending.length ? (
            <Card>
              <CardContent>Every month in the old app&apos;s roster is already the same in mendeez-live. Nothing to sync.</CardContent>
            </Card>
          ) : null}
          {sync.months.map((d) => {
            const actionable = d.status === "new" || d.status === "changed";
            return (
              <section key={d.month} className="mt-4">
                <Card>
                  <CardContent>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label className="leading-normal">
                        {actionable ? <Checkbox name={`m_${d.month}`} value={d.stamp} defaultChecked={!d.editedHere} /> : null}
                        {monthLabel(d.month)}
                      </Label>
                      <Badge className={actionable ? "bg-amber-50 text-amber-800" : "bg-muted text-muted-foreground"}>{SYNC_STATUS[d.status]}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {d.status !== "only_here" ? `Old app saved ${stampLabel(d.oldAt)}${d.oldBy ? ` by ${d.oldBy}` : ""}` : "Not in the old app's roster"}
                      {d.liveAt ? ` · mendeez-live saved ${stampLabel(d.liveAt)}` : ""}
                    </p>
                    {d.editedHere ? (
                      <p className="mt-2 text-sm text-amber-700">This month was saved in mendeez-live after the old app last saved it. Syncing would replace that edit, so it is not ticked. Tick it only if the old app&apos;s version is the right one.</p>
                    ) : null}
                    {actionable && (d.people.length || d.flags.length) ? (
                      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm">
                        {d.people.map((p) => (
                          <li key={p.code}>{describe(p)}</li>
                        ))}
                        {d.flags.map((f) => (
                          <li key={f.shop + f.text}>
                            {shop(f.shop)}: {f.text}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </CardContent>
                </Card>
              </section>
            );
          })}
          {pending.length ? (
            <div className="mt-4 flex items-center gap-3">
              <Button type="submit">Sync ticked months</Button>
              <p className="text-xs text-muted-foreground"><Info label="How this works">GitHub is read again on save. If anything changed since this page opened, nothing is saved.</Info></p>
            </div>
          ) : null}
        </form>
      )}
    </Shell>
  );
}
