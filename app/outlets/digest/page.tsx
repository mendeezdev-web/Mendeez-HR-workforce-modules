import Link from "next/link";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { scopeFor } from "@/lib/access-shops";
import type { Digest } from "@/lib/cron/pwalk-digest";
import { readAppConfig } from "@/lib/live/app-config";

export const dynamic = "force-dynamic";

type Stored = { latest: Digest | null; history: Digest[] };

function dayLabel(day: string) {
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

// Head office's view of the 17:00 photo-walk digest. Only the head-office scope may open it.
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

  const stored = await readAppConfig<Stored>("photo_walk_digest", { fresh: true });
  const history = stored?.history ?? [];
  const digest = (raw.date && history.find((h) => h.date === raw.date)) || stored?.latest || null;

  return (
    <Shell title="Walk digest" email={email}>
      <Link href="/outlets/walk" className="text-sm underline">Daily walk</Link>

      {!digest ? (
        <ReadMore text="No digest has been written yet. It is written at 17:00 Pakistan time each day." lines={2} className="mt-4 text-sm text-muted-foreground" />
      ) : (
        <>
          <p className="mt-4 text-sm font-medium">{dayLabel(digest.date)} · written {digest.at}</p>
          <ReadMore text={digest.line} lines={4} className={`mt-2 rounded-xl p-4 text-sm ring-1 ring-foreground/10 ${digest.summary.ai_unread ? "bg-red-50 text-red-800" : "bg-card"}`} />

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

      {history.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium">Earlier digests</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {history.map((h) => (
              <Link
                key={h.date}
                href={`/outlets/digest?date=${h.date}`}
                className={`rounded-lg px-3 py-2 text-sm ring-1 ring-foreground/10 ${digest && h.date === digest.date ? "bg-primary text-primary-foreground" : "bg-card"}`}
              >
                {dayLabel(h.date)}
              </Link>
            ))}
          </div>
        </>
      ) : null}
    </Shell>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {detail ? <p className="mt-1 text-sm text-muted-foreground">{detail}</p> : null}
    </div>
  );
}
