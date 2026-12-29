import { IMPORT_ERRORS } from "@/lib/constants";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { AuditedImport } from "@/components/audited-import";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { person, requireModule } from "@/lib/access";
import { auditedUploads, readAuditedMonths } from "@/lib/live/finance-audited";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const dynamic = "force-dynamic";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" });

export default async function AuditedImportPage({ searchParams }: { searchParams: Promise<{ saved?: string; e?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const stored = await readAuditedMonths().catch(() => []);
  const uploads = await auditedUploads();
  const last = stored.at(-1)?.month;
  const first = stored[0]?.month;

  return (
    <Shell title="Profit and loss" email={email} info={<>Upload Shoaib&apos;s audited management accounts. The file is checked first and nothing is saved until you press Save. A sheet changes only the months in it; the whole file replaces the stored copy.</>}>
      
      <p className="mt-2 text-sm">
        Stored now: {stored.length ? `${stored.length} months, ${first} to ${last}.` : "nothing yet."}
      </p>
      {q.saved ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">Saved. The audited P&amp;L now uses these accounts.</AlertDescription></Alert> : null}
      {q.e ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{IMPORT_ERRORS[q.e] ?? "Something went wrong. Try again."}</AlertDescription></Alert> : null}
      <AuditedImport />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Upload history</h2>
      {uploads == null ? (
        <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">The upload history could not be read. If the SQL file 0024_finance_imports.sql has not been run, a file can be checked but not saved.</AlertDescription></Alert>
      ) : uploads.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No file has been saved since the history began.</p>
      ) : (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Saved</TableHead><TableHead>By</TableHead><TableHead>File</TableHead><TableHead>Months held after</TableHead><TableHead>Added</TableHead><TableHead>Changed</TableHead><TableHead>Taken out</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {uploads.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="whitespace-nowrap">{when(u.at)}</TableCell>
                    <TableCell>{person(u.by)?.name || u.by}</TableCell>
                    <TableCell>{u.file || "—"}</TableCell>
                    <TableCell>{u.months}: {u.first} to {u.last}</TableCell>
                    <TableCell>{u.added.join(", ") || "—"}</TableCell>
                    <TableCell>{u.changed.join(", ") || "—"}</TableCell>
                    <TableCell>{u.dropped.join(", ") || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      <p className="mt-6 text-sm">
        <Link href="/finance/pl" className="underline">Back to Profit and loss</Link>
      </p>
    </Shell>
  );
}
