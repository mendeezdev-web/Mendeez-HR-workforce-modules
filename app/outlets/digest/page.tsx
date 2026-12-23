import { DAYS_LISTED } from "@/lib/constants";
import type { Digest } from "@/lib/types";
import Link from "next/link";
import { LinkTabs } from "@/components/link-tabs";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { scopeFor } from "@/lib/access-shops";
import { getLiveDigest } from "@/lib/live/pwalk-digest-live";
import { pktToday } from "@/lib/services/dates";

export const dynamic = "force-dynamic";

function daysBefore(date: string, n: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") - n * 864e5).toISOString().slice(0, 10);
}

function dayLabel(day: string) {
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

// Head office's photo-walk digest, built live for any day (no 17:00 job). Only the head-office scope may open it.
export default async function WalkDigestPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const email = await requireModule("outlets");
  const headOffice = (await scopeFor(email)).all;
  const raw = await searchParams;

  if (!headOffice) {
    return (
      <Shell title="Walk digest" email={email}>
        <p className="mt-6 text-sm">The walk digest is for head office. Your shop&apos;s walk is on the daily walk page.</p>
        <Link href="/outlets/walk" className="mt-3 inline-block text-sm underline">Daily walk</Link>
      </Shell>
    );
  }

  const today = pktToday();
  const date = raw.date && /^d{4}-d{2}-d{2}$/.test(raw.date) && raw.date <= today ? raw.date : today;
  let digest: Digest | null = null;
  try {
    digest = await getLiveDigest(date);
  } catch {
    digest = null;
  }
  const history = Array.from({ length: DAYS_LISTED }, (_, i) => ({ date: daysBefore(today, i) }));

  return (
    <Shell title="Walk digest" email={email}>
      <Link href="/outlets/walk" className="text-sm underline">Daily walk</Link>

      {!digest ? (
        <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">The digest could not be built: the walks or the defect book could not be read. Reload in a minute.</AlertDescription></Alert>
      ) : (
        <>
          <p className="mt-4 text-sm font-medium">{dayLabel(digest.date)} · as of {digest.at}{digest.date === today ? " (so far today)" : ""}</p>
          {digest.date !== today ? <p className="mt-1 text-xs text-muted-foreground">Defect counts are today&apos;s defect book measured against this day: the book keeps no history.</p> : null}
          <Alert variant={digest.summary.ai_unread ? "error" : "default"} role="note" className="mt-2 p-4">
            <AlertDescription className="text-inherit">
              <ReadMore text={digest.line} lines={4} />
            </AlertDescription>
          </Alert>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Walked" value={`${digest.summary.walked} of ${digest.shops.length}`} detail={`${digest.summary.in_progress} in progress · ${digest.summary.not_walked} not started`} />
            <Tile label="Late" value={String(digest.summary.late)} />
            <Tile label="Critical issues" value={String(digest.summary.critical)} />
            <Tile label="Pictures not analysed" value={`${digest.summary.ai_unread} of ${digest.summary.ai_photos}`} detail={digest.summary.ai_reason || undefined} />
            <Tile label="Open defects" value={String(digest.summary.open_defects)} detail={`${digest.summary.red_defects} seen 3+ times · ${digest.summary.defects_over_7d} older than 7 days`} />
            <Tile label="Waiting for close" value={String(digest.summary.evidence_waiting)} detail="Fixed on photo" />
          </div>

          <div className="mt-6 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  <TableHead>Walk</TableHead>
                  <TableHead>Finished</TableHead>
                  <TableHead className="text-right">Condition</TableHead>
                  <TableHead className="text-right">Compliance</TableHead>
                  <TableHead className="text-right">Critical</TableHead>
                  <TableHead className="text-right">Open</TableHead>
                  <TableHead className="text-right">Red</TableHead>
                  <TableHead className="text-right">Over 7 days</TableHead>
                  <TableHead>Flags</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {digest.shops.map((s) => (
                  <TableRow key={s.code}>
                    <TableCell>{s.name}</TableCell>
                    <TableCell>{s.status === "done" ? "Done" : s.status === "open" ? "In progress" : "Not started"}{s.late ? " · late" : ""}</TableCell>
                    <TableCell>{s.finished_at ? s.finished_at.slice(11, 16) : "—"}</TableCell>
                    <TableCell className="text-right">{s.condition == null ? "—" : s.condition + "%"}</TableCell>
                    <TableCell className="text-right">{s.compliance == null ? "—" : s.compliance + "%"}</TableCell>
                    <TableCell className={`text-right ${s.critical.length ? "font-medium text-red-700" : ""}`}>{s.critical.length}</TableCell>
                    <TableCell className="text-right">{s.open_defects}</TableCell>
                    <TableCell className="text-right">{s.red_defects}</TableCell>
                    <TableCell className="text-right">{s.defects_over_7d}</TableCell>
                    <TableCell className="text-muted-foreground">{s.flags.map((f) => f.replace(/_/g, " ")).join(", ") || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <>
          <h2 className="mt-8 text-sm font-medium">Other days</h2>
          <LinkTabs
            label="Other days"
            className="mt-3"
            items={history.map((h) => ({ href: `/outlets/digest?date=${h.date}`, label: dayLabel(h.date), current: h.date === date }))}
          />
      </>
    </Shell>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        {detail ? <p className="mt-1 text-sm text-muted-foreground">{detail}</p> : null}
      </CardContent>
    </Card>
  );
}
