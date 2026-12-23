import { IMPORT_ERRORS } from "@/lib/constants";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { AuditedImport } from "@/components/audited-import";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { requireModule } from "@/lib/access";
import { readAuditedMonths } from "@/lib/live/finance-audited";

export const dynamic = "force-dynamic";

export default async function AuditedImportPage({ searchParams }: { searchParams: Promise<{ saved?: string; e?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const stored = await readAuditedMonths().catch(() => []);
  const last = stored.at(-1)?.month;
  const first = stored[0]?.month;

  return (
    <Shell title="Profit and loss" email={email} info={<>Upload Shoaib&apos;s audited management accounts. The file is checked first, then saved over the stored copy for every month it contains.</>}>
      
      <p className="mt-2 text-sm">
        Stored now: {stored.length ? `${stored.length} months, ${first} to ${last}.` : "nothing yet."}
      </p>
      {q.saved ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">Saved. The audited P&amp;L now uses this file.</AlertDescription></Alert> : null}
      {q.e ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{IMPORT_ERRORS[q.e] ?? "Something went wrong. Try again."}</AlertDescription></Alert> : null}
      <AuditedImport />
      <p className="mt-6 text-sm">
        <Link href="/finance/pl" className="underline">Back to Profit and loss</Link>
      </p>
    </Shell>
  );
}
