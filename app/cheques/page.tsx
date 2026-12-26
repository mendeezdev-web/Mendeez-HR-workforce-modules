import { ChequeActions, ChequeForm } from "@/components/cheque-forms";
import { ChequeList } from "@/components/cheque-list";
import { readPage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { canOpen, requireModule } from "@/lib/access";
import { CHEQUES_PAGE } from "@/lib/constants";
import { editsCheques, listCheques } from "@/lib/services/cheques";
import { userMessage } from "@/lib/services/errors";
import type { Cheque, ChequeEvent } from "@/lib/types";
import { FinanceNav } from "../finance/_nav";

export const dynamic = "force-dynamic";
// Reading a cheque photo is a vision call inside this page's server action.
export const maxDuration = 60;

const DID: Record<ChequeEvent["action"], string> = { added: "Added", edited: "Edited", cleared: "Marked cleared", not_cleared: "Marked not cleared" };

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" });

// Cheques: Waqar enters the cheques and marks them cleared. Finance logins look only, and Production
// sees the same list on its own screen (app/production, view "cheques").
export default async function ChequesPage({ searchParams }: { searchParams: Promise<{ show?: string; page?: string }> }) {
  const email = await requireModule("cheques");
  const q = await searchParams;
  const edits = editsCheques(email);
  let cheques: Cheque[] | null = null;
  try {
    cheques = await listCheques();
  } catch (e) {
    userMessage(e, "", 300, "cheques");
  }

  return (
    <Shell title="Cheques" email={email} info={<>Cheques issued to vendors and whether the bank has cleared them. Only Waqar adds and changes them; Production sees the date, vendor, amount and status.</>}>
      {canOpen(email, "finance") ? <FinanceNav active="cheques" /> : null}
      {edits ? (
        <Card className="mt-4">
          <CardHeader><CardTitle className="text-base">Add a cheque</CardTitle></CardHeader>
          <CardContent><ChequeForm /></CardContent>
        </Card>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">View only. Waqar adds and updates the cheques.</p>
      )}
      {cheques ? (
        <ChequeList
          cheques={cheques}
          show={q.show}
          page={readPage(q.page)}
          path={CHEQUES_PAGE}
          extra={(c) => (
            <div className="grid gap-1.5">
              {edits ? <ChequeActions cheque={c} /> : null}
              {c.photo ? <a href={`/api/cheques/photo?id=${c.photo}`} target="_blank" rel="noreferrer" className="text-sm underline">Photo</a> : null}
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">History</summary>
                {c.history.map((h, i) => (
                  <p key={i}>
                    {DID[h.action]} by {h.by_name}, {when(h.at)}
                    {h.before ? ` (was ${h.before.issue_date}, ${h.before.vendor}, Rs ${h.before.amount.toLocaleString("en-PK")})` : ""}
                  </p>
                ))}
              </details>
            </div>
          )}
        />
      ) : (
        <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">The cheques could not be read, so none are shown. Reload in a minute.</AlertDescription></Alert>
      )}
    </Shell>
  );
}
