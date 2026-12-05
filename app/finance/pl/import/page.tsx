import Link from "next/link";
import { Shell } from "@/components/shell";
import { AuditedImport } from "@/components/audited-import";
import { requireModule } from "@/lib/access";
import { readAuditedMonths } from "@/lib/live/finance-audited";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  check: "The file did not pass the check when it was saved. Choose it again.",
};

export default async function AuditedImportPage({ searchParams }: { searchParams: Promise<{ saved?: string; e?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const stored = await readAuditedMonths().catch(() => []);
  const last = stored.at(-1)?.month;
  const first = stored[0]?.month;

  return (
    <Shell title="Profit and loss" email={email}>
      <p className="mt-4 text-sm text-muted-foreground">
        Upload Shoaib&apos;s audited management accounts. The file is checked first, then saved over the stored copy for every month it contains.
      </p>
      <p className="mt-2 text-sm">
        Stored now: {stored.length ? `${stored.length} months, ${first} to ${last}.` : "nothing yet."}
      </p>
      {q.saved ? <p className="mt-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Saved. The audited P&amp;L now uses this file.</p> : null}
      {q.e ? <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{ERRORS[q.e] ?? "Something went wrong. Try again."}</p> : null}
      <AuditedImport />
      <p className="mt-6 text-sm">
        <Link href="/finance/pl" className="underline">Back to Profit and loss</Link>
      </p>
    </Shell>
  );
}
