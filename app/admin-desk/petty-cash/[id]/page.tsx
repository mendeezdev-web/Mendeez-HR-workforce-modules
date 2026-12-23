import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { homeFor } from "@/lib/access";
import { decidePettySheetAction } from "@/lib/actions/petty-sheets";
import { PETTY_SHEET_MESSAGES, PETTY_SHEETS_PAGE } from "@/lib/constants";
import { approvesPettySheets, opensPettySheets, preparesPettySheets, readPettySheet, seesPettySheet } from "@/lib/services/petty-sheets";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { SheetLines } from "../lines";
import { rs, STATUS, when } from "../shared";

export const dynamic = "force-dynamic";

const ACTION = { submitted: "Sent for approval", approved: "Approved", rejected: "Rejected", returned: "Sent back for correction", replaced: "Replaced by a corrected sheet" } as const;

export default async function PettySheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; e?: string }> }) {
  const email = await requireUser();
  if (!opensPettySheets(email)) redirect(homeFor(email));
  const { id } = await params;
  const sheet = await readPettySheet(id);
  if (!sheet || !seesPettySheet(email, sheet)) notFound();
  const q = await searchParams;
  const message = PETTY_SHEET_MESSAGES[q.ok || q.e || ""];
  const mine = sheet.by.toLowerCase() === email.toLowerCase();

  return (
    <Shell title="Petty cash sheet" email={email}>
      <p className="text-sm">
        <Link href={PETTY_SHEETS_PAGE} className="text-muted-foreground underline">Back to petty cash sheets</Link>
      </p>
      {message ? <Alert variant={message[0] ? "success" : "error"} className="mt-3"><AlertDescription className="text-inherit">{message[1]}</AlertDescription></Alert> : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">{sheet.file_name}</h2>
        <Badge variant={STATUS[sheet.status].variant}>{STATUS[sheet.status].label}</Badge>
        <a href={`${PETTY_SHEETS_PAGE}/${sheet.id}/file`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "ml-auto")}>Download file</a>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Sent by {sheet.by_name} on {when(sheet.at)} · {sheet.lines.length} lines · {rs(sheet.total)}
        {sheet.replaces ? <> · corrects <Link href={`${PETTY_SHEETS_PAGE}/${sheet.replaces}`} className="underline">an earlier sheet</Link></> : null}
      </p>

      <div className="mt-4">
        <SheetLines lines={sheet.lines} total={sheet.total} />
      </div>

      {sheet.status === "waiting" && approvesPettySheets(email) ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">Your decision on the whole sheet</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={decidePettySheetAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={sheet.id} />
              <div className="grid min-w-64 flex-1 gap-1.5">
                <Label htmlFor="note">Remarks (needed to reject or send back)</Label>
                <Input id="note" name="note" maxLength={300} />
              </div>
              <Button type="submit" name="decision" value="approved">Approve</Button>
              <Button type="submit" name="decision" value="returned" variant="outline">Send back for correction</Button>
              <Button type="submit" name="decision" value="rejected" variant="destructive">Reject</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {sheet.status === "returned" && mine && preparesPettySheets(email) ? (
        <p className="mt-6">
          <Link href={`${PETTY_SHEETS_PAGE}/upload?replaces=${sheet.id}`} className={buttonVariants({ size: "sm" })}>Upload the corrected sheet</Link>
        </p>
      ) : null}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">History</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm">
            {sheet.history.map((h, i) => (
              <li key={i}>
                <span className="font-medium">{ACTION[h.action]}</span> by {h.by_name} · {when(h.at)}
                {h.note ? <span className="block text-muted-foreground">{h.note}</span> : null}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </Shell>
  );
}
