import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { homeFor } from "@/lib/access";
import { PETTY_SHEET_MESSAGES, PETTY_SHEETS_PAGE } from "@/lib/constants";
import { pettyTotals } from "@/lib/petty-sheet";
import { userMessage } from "@/lib/services/errors";
import { changesPettySheet, listPettySheets, opensPettySheets, preparesPettySheets, seesPettySheet } from "@/lib/services/petty-sheets";
import { requireUser } from "@/lib/session";
import type { PettySheet } from "@/lib/types";
import { PettyPdfButton } from "./pdf-button";
import { rs, STATUS, when } from "./shared";

export const dynamic = "force-dynamic";

// Admin > Petty Cash: petty cash reports typed here, read from pictures of bills, or prepared in Excel, and sent to Ata Sb. The month filter is the
// month a sheet was sent (Pakistan time).
export default async function PettyCashSheetsPage({ searchParams }: { searchParams: Promise<{ month?: string; ok?: string }> }) {
  const email = await requireUser();
  if (!opensPettySheets(email)) redirect(homeFor(email));
  const q = await searchParams;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || "") ? String(q.month) : "";
  let sheets: PettySheet[] = [];
  let readError = "";
  try {
    sheets = (await listPettySheets()).filter((s) => seesPettySheet(email, s));
  } catch (e) {
    readError = userMessage(e, "The sheets could not be read.");
  }
  const shown = month ? sheets.filter((s) => new Date(new Date(s.at).getTime() + 5 * 3600_000).toISOString().startsWith(month)) : sheets;
  const { all, branches } = pettyTotals(shown);
  const message = PETTY_SHEET_MESSAGES[q.ok || ""];
  const tiles = [
    ["Total requested", all.requested],
    ["Total approved", all.approved],
    ["Total pending", all.pending],
    ["Total rejected", all.rejected],
  ] as const;

  return (
    <Shell
      title="Petty cash sheets"
      email={email}
      info={<>Type the entries, let the dashboard read them from pictures of the bills, or upload the Excel template. Ata Sb approves the sheet, rejects it or sends it back for correction. You can edit or delete your own sheet until it is approved or rejected. This is separate from the shops&apos; petty box and from the Admin expense sheet, so do not enter the same bill in two places.</>}
    >
      <p className="text-sm">
        <Link href="/admin-desk" className="text-muted-foreground underline">Back to Admin and IT</Link>
      </p>

      {message ? <Alert variant={message[0] ? "success" : "error"} className="mt-3"><AlertDescription className="text-inherit">{message[1]}</AlertDescription></Alert> : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {preparesPettySheets(email) ? <Link href={`${PETTY_SHEETS_PAGE}/new`} className={buttonVariants({ size: "sm" })}>Add entries</Link> : null}
        {preparesPettySheets(email) ? <Link href={`${PETTY_SHEETS_PAGE}/new?from=picture`} className={buttonVariants({ size: "sm" })}>Add from picture</Link> : null}
        {preparesPettySheets(email) ? <Link href={`${PETTY_SHEETS_PAGE}/upload`} className={buttonVariants({ variant: "outline", size: "sm" })}>Upload Excel Sheet</Link> : null}
        <a href={`${PETTY_SHEETS_PAGE}/template`} className={buttonVariants({ variant: "outline", size: "sm" })}>Download template</a>
        <a href={`${PETTY_SHEETS_PAGE}/export${month ? `?month=${month}` : ""}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Approved only (Excel)</a>
        <a href={`${PETTY_SHEETS_PAGE}/export?all=1${month ? `&month=${month}` : ""}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Excel</a>
        <PettyPdfButton query={`all=1${month ? `&month=${month}` : ""}`} />
        <form className="ml-auto flex items-center gap-2">
          <Input type="month" name="month" defaultValue={month} aria-label="Month the sheet was sent" className="h-8 w-44" />
          <Button type="submit" size="sm" variant="outline">Show month</Button>
          {month ? <Link href={PETTY_SHEETS_PAGE} className="text-sm underline">All</Link> : null}
        </form>
      </div>

      {readError ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">The sheets could not be read, so nothing is shown. Nothing has been lost. Reload in a minute. ({readError.slice(0, 200)})</AlertDescription></Alert> : null}

      {!readError ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tiles.map(([label, value]) => (
              <Card key={label}>
                <CardContent>
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="text-xl font-semibold tabular-nums">{rs(value)}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          {all.returned ? <p className="mt-2 text-sm text-muted-foreground">{rs(all.returned)} is sent back for correction.</p> : null}

          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-base">Branch / department report</CardTitle>
            </CardHeader>
            <CardContent>
              {branches.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Branch / Department</TableHead>
                      <TableHead className="text-right">Requested</TableHead>
                      <TableHead className="text-right">Approved</TableHead>
                      <TableHead className="text-right">Pending</TableHead>
                      <TableHead className="text-right">Rejected</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {branches.map((b) => (
                      <TableRow key={b.branch}>
                        <TableCell>{b.branch}</TableCell>
                        {[b.requested, b.approved, b.pending, b.rejected].map((n, i) => <TableCell key={i} className="text-right tabular-nums">{rs(n)}</TableCell>)}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-base">Sheets ({shown.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {shown.length === 0 ? (
                <p className="text-sm text-muted-foreground">No sheet has been sent{month ? " in this month" : " yet"}.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Sent</TableHead>
                      <TableHead className="min-w-48">Sheet</TableHead>
                      <TableHead>Sent by</TableHead>
                      <TableHead className="text-right">Lines</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="whitespace-nowrap">{when(s.at)}</TableCell>
                        <TableCell className="whitespace-normal"><Link href={`${PETTY_SHEETS_PAGE}/${s.id}`} className="underline">{s.file_name}</Link></TableCell>
                        <TableCell>{s.by_name}</TableCell>
                        <TableCell className="text-right tabular-nums">{s.lines.length}</TableCell>
                        <TableCell className="text-right tabular-nums">{rs(s.total)}</TableCell>
                        <TableCell className="whitespace-normal">
                          <Badge variant={STATUS[s.status].variant}>{STATUS[s.status].label}</Badge>
                          {s.decided_at ? <span className="mt-1 block text-xs text-muted-foreground">{s.decided_by_name} · {when(s.decided_at)}</span> : null}
                        </TableCell>
                        <TableCell>{changesPettySheet(email, s) ? <Link href={`${PETTY_SHEETS_PAGE}/${s.id}/edit`} className="text-sm underline">Edit</Link> : null}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </Shell>
  );
}
