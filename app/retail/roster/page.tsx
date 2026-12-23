import { SHOPS } from "@/lib/constants";
import type { RosterPerson } from "@/lib/types";
import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { LinkTabs } from "@/components/link-tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RosterForm, RosterNotice } from "@/components/roster-form";
import { getRetailRoster, monthLabel, scopedRoster } from "@/lib/live/retail-roster";
import { requireUser } from "@/lib/session";
import { scopedCodes } from "@/lib/access-shops";
import { canOpen, person } from "@/lib/access";
import { rosterLock, rosterPowers } from "@/lib/roster-rules";

import { ReadMore } from "@/components/read-more";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(value: number | null) {
  return value == null ? "—" : "Rs " + pkr.format(value);
}

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return stamp;
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.slice(11, 16);
  return time ? `${label} ${time}` : label;
}

/** Today in Pakistan time (UTC+5) as yyyy-mm-dd, read once per request: the page is rendered per request on the server. */
function pktToday() {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
}

function personMeta(person: RosterPerson, windowDays: number) {
  const bits = [];
  if (person.designation) bits.push(person.designation);
  if (person.home) bits.push("Home " + person.home);
  if (person.noSales) bits.push(`No sales in the last ${windowDays} days`);
  else if (person.bills) bits.push(`${pkr.format(person.bills)} bills`);
  if (person.active === false) bits.push("Not active");
  return bits.join(" · ");
}

export default async function RetailRosterPage({ searchParams }: { searchParams: Promise<{ month?: string; page?: string; saved?: string; e?: string }> }) {
  const email = await requireUser();
  const query = await searchParams;
  const within = await scopedCodes(email);
  const full = await getRetailRoster(query.month);
  const data = within ? scopedRoster(full, within) : full;
  const unassigned = slicePage(data.unassigned, readPage(query.page));
  const sellers = data.shops.reduce((sum, shop) => sum + shop.sellers.length, 0);
  const managers = data.shops.filter((shop) => shop.manager).length;
  const suggested = data.shops.filter((shop) => shop.warning === "suggested").length;
  // Everyone on the roster, with where they are now, for the placements form. A suggested manager is shown as a
  // seller, so saving the form does not make the suggestion permanent.
  const placed = new Map<string, { code: string; name: string; shop: string; manager: boolean }>();
  for (const shop of data.shops) {
    if (shop.manager && shop.warning !== "suggested") placed.set(shop.manager.code, { code: shop.manager.code, name: shop.manager.name, shop: shop.code, manager: true });
    else if (shop.manager) placed.set(shop.manager.code, { code: shop.manager.code, name: shop.manager.name, shop: shop.code, manager: false });
    for (const seller of shop.sellers) placed.set(seller.code, { code: seller.code, name: seller.name, shop: shop.code, manager: false });
  }
  for (const person of data.unassigned) if (!placed.has(person.code)) placed.set(person.code, { code: person.code, name: person.name, shop: "", manager: false });
  const people = [...placed.values()].sort((a, b) => a.name.localeCompare(b.name));
  const powers = rosterPowers(person(email)?.role, canOpen(email, "ceo"), email);
  const lock = rosterLock(data.month, pktToday(), powers);

  return (
    <Shell title="Roster" email={email}>
      <ReadMore text="Who is at which shop, and who the manager is. The manager is left out of the personal target. The shop target is split evenly across the sellers. Moving someone, or naming the manager, is done in the placements form at the bottom of the page. A regional manager changes only the shops of that area. The current month locks after the 5th; after that only head office can change it, and only an admin can change a past month. The latest month opens first." lines={3} className="mt-3 text-sm text-muted-foreground" />
      {data.note ? <ReadMore text={data.note} lines={2} className="mt-2 text-sm text-muted-foreground" /> : null}
      {data.savedAt ? <p className="mt-2 text-sm text-muted-foreground">These placements were saved {savedLabel(data.savedAt)}.</p> : null}
      {data.pending ? <ReadMore text="No placements are saved for this month, so this is the starting roster. A suggested manager is not saved, and the seller count leaves that person out." lines={2} className="mt-2 text-sm text-muted-foreground" /> : null}
      {data.peopleSaved ? <ReadMore text={`The staff list was saved ${savedLabel(data.peopleSaved)}. Someone added after that is not listed yet.`} lines={2} className="mt-2 text-sm text-muted-foreground" /> : <ReadMore text="The full staff list is not on this server, so only people already on a shop roster are shown." lines={2} className="mt-2 text-sm text-muted-foreground" />}
      {data.duplicate ? <p className="mt-2 text-sm text-muted-foreground">A person is listed at more than one shop. The last shop is the one shown.</p> : null}
      {!within && powers.canEdit ? (
        <p className="mt-2 text-sm">
          <Link href="/retail/roster/sync" className="underline underline-offset-2">
            Sync from the old app
          </Link>
          <span className="text-muted-foreground"> · copies roster changes made in the old app, after showing you what changes</span>
        </p>
      ) : null}
      {data.error ? (
        <Card className="mt-4">
          <CardContent>
            <ReadMore text={data.error} lines={3} />
          </CardContent>
        </Card>
      ) : null}

      {data.months.length ? (
        <LinkTabs
          label="Month"
          items={data.months.map((month) => ({ href: month === data.months[data.months.length - 1] ? "/retail/roster" : `/retail/roster?month=${month}`, label: monthLabel(month), current: month === data.month }))}
        />
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{data.label}</p>
            <p className="mt-1 text-2xl font-semibold">{data.shops.length} shops</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Sellers</p>
            <p className="mt-1 text-2xl font-semibold">{pkr.format(sellers)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Managers</p>
            <p className="mt-1 text-2xl font-semibold">{pkr.format(managers)}</p>
            {suggested ? <p className="mt-1 text-xs text-muted-foreground">{pkr.format(suggested)} suggested, not saved</p> : null}
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Not assigned</p>
            <p className="mt-1 text-2xl font-semibold">{pkr.format(data.unassigned.length)}</p>
          </CardContent>
        </Card>
      </div>

      {data.shops.map((shop) => (
        <section key={shop.code} className="mt-8">
          <h2 className="text-sm font-medium">{shop.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Shop target {money(shop.target)} · {pkr.format(shop.sellers.length)} seller{shop.sellers.length === 1 ? "" : "s"}
            {shop.split != null ? ` · ${money(shop.split)} each` : ""}
            {shop.manager ? ` · Manager ${shop.manager.name}` : " · no manager"}
          </p>
          {shop.warning === "suggested" ? <p className="mt-1 text-sm text-amber-700">Suggested from the job title, and not saved. The share above leaves this person out.</p> : null}
          {shop.warning === "two" ? <ReadMore text={`Two manager titles and no star: ${shop.titled.join(", ")}. The shop target stays split over everyone listed.`} lines={2} className="mt-1 text-sm text-amber-700" /> : null}
          {shop.warning === "none" ? <p className="mt-1 text-sm text-muted-foreground">No manager marked. The shop target is split over everyone listed.</p> : null}
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shop.manager ? (
                  <TableRow>
                    <TableCell>{shop.manager.name}</TableCell>
                    <TableCell>{shop.manager.suggested ? "Suggested manager" : "Manager"}</TableCell>
                    <TableCell className="text-muted-foreground">{personMeta(shop.manager, data.windowDays)}</TableCell>
                  </TableRow>
                ) : null}
                {shop.sellers.map((person) => (
                  <TableRow key={person.code}>
                    <TableCell>{person.name}</TableCell>
                    <TableCell>Seller</TableCell>
                    <TableCell className="text-muted-foreground">{personMeta(person, data.windowDays)}</TableCell>
                  </TableRow>
                ))}
                {!shop.manager && !shop.sellers.length ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-muted-foreground">Nobody is assigned to this shop.</TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </section>
      ))}

      <RosterNotice flag={query.saved ? "saved" : query.e} />
      {data.month && !data.error && !powers.canEdit ? (
        <Card className="mt-6">
          <CardContent className="text-muted-foreground">Only Asher can edit the roster. Ask him to move or add someone.</CardContent>
        </Card>
      ) : null}
      {data.month && !data.error && powers.canEdit && lock.locked ? (
        <Card className="mt-6">
          <CardContent>{lock.why}</CardContent>
        </Card>
      ) : null}
      {data.month && !data.error && powers.canEdit && !lock.locked ? (
        <RosterForm month={data.month} shops={SHOPS.filter((s) => !within || within.includes(s.code)).map((s) => ({ code: s.code, name: s.name }))} people={people} />
      ) : null}

      <h2 className="mt-8 text-sm font-medium">Not assigned</h2>
      <ReadMore text="People at the nine shops who are not on a roster this month. Manager titles come first, then the busiest. Place them in the form above." lines={2} className="mt-2 text-sm text-muted-foreground" />
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead>Detail</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {unassigned.rows.map((person) => (
              <TableRow key={person.code}>
                <TableCell>{person.name}</TableCell>
                <TableCell className="text-muted-foreground">{personMeta(person, data.windowDays)}</TableCell>
              </TableRow>
            ))}
            {!unassigned.total ? (
              <TableRow>
                <TableCell colSpan={2} className="text-muted-foreground">Everyone on the staff list is on a shop.</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...unassigned} href={(n) => pageHref("/retail/roster", { month: query.month && query.month !== data.months[data.months.length - 1] ? query.month : undefined }, n)} />
    </Shell>
  );
}
