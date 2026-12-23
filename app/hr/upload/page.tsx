import { Info } from "@/components/info";
import { PAYROLL_COLUMNS } from "@/lib/constants";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PayrollUpload } from "@/components/hr/payroll-upload";
import { hrFullAccess, listHrCycles } from "@/lib/live/hr";
import { hrBankAccess } from "@/lib/live/hr-bank";
import { requireModule } from "@/lib/access";
import { userMessage } from "@/lib/services/errors";

export const dynamic = "force-dynamic";

function nextMonth(period: string) {
  const y = +period.slice(0, 4);
  const m = +period.slice(5, 7);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

function lastMonthPkt() {
  const now = new Date(Date.now() + 5 * 3600e3);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth(); // 0-based: this is last month's 1-based number
  return m === 0 ? `${y - 1}-12` : `${y}-${String(m).padStart(2, "0")}`;
}

// HR uploads each month's payroll here. There is no live payroll or TimeTrax connection, so this is how a new cycle
// reaches /hr. The file is read in the browser; see components/hr/payroll-upload.tsx and lib/actions/hr-upload.ts.
export default async function HrUploadPage() {
  const email = await requireModule("hr");
  if (!hrFullAccess(email)) {
    return (
      <Shell title="Upload payroll" email={email}>
        <p className="text-sm text-muted-foreground">Uploading payroll is for HR only.</p>
      </Shell>
    );
  }

  let cycles: Awaited<ReturnType<typeof listHrCycles>> = [];
  let readError = "";
  try {
    cycles = await listHrCycles();
  } catch (e) {
    readError = userMessage(e, "Something went wrong. Try again in a minute.", 200);
  }
  const latest = cycles[0]?.period || "";
  const suggested = latest ? nextMonth(latest) : lastMonthPkt();
  const bank = hrBankAccess(email);

  return (
    <Shell title="Upload payroll" email={email} info={<><Link href="/hr" className="underline">HR</Link> shows the latest payroll month saved here. Choose the month&apos;s payroll file below: the Excel file itself (.xlsx, its first sheet is read) or a CSV saved from it. Nothing is saved until you press Save.</>}>
      
      {readError ? (
        <Alert variant="error" className="mt-3">
          <AlertDescription className="text-inherit">The saved months could not be read ({readError}). You can still check a file; saving may fail until this clears.</AlertDescription>
        </Alert>
      ) : null}

      <PayrollUpload defaultPeriod={suggested} />

      <section className="mt-8 grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Columns the file needs{" "}<Info>One row per person, headings in one row near the top. Employee ID, Name, Gross and Net are required; the rest are used when present. Other spellings are accepted (for example Emp Code, Net Pay, Overtime). A blank deduction is read as 0. A CNIC column is ignored and never leaves your computer.</Info></h2>
          <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            {PAYROLL_COLUMNS.map((c) => (
              <li key={c.key}>
                {c.label}
                {c.required ? <span className="text-red-700"> *</span> : null}
                {c.key.startsWith("bank_") ? <span className="text-muted-foreground"> (HR role only)</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground"><Info label="How this works">{bank
              ? "Bank name, account and title are saved for the month and shown only to the HR role; every opening of a full number is logged."
              : "Bank columns are saved only when someone with the HR role uploads. From your login they are left out."}{" "}Exits, final settlements, red flags and salary outliers are not in a payroll file, so an uploaded month leaves them blank.</Info></p>
        </div>
        <div>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Saved months</h2>
          {cycles.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">{readError ? "—" : "None yet."}</p>
          ) : (
            <ul className="mt-2 grid gap-1 text-sm">
              {cycles.map((c) => (
                <li key={c.period}>
                  <span className="font-medium tabular-nums">{c.period}</span>{" "}
                  <span className="text-muted-foreground">· saved {String(c.imported_at || "").slice(0, 10)} · {c.source}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </Shell>
  );
}
