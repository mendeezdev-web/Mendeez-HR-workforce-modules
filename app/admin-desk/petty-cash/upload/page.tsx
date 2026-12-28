import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { homeFor } from "@/lib/access";
import { PETTY_SHEETS_PAGE } from "@/lib/constants";
import { preparesPettySheets } from "@/lib/services/petty-sheets";
import { requireUser } from "@/lib/session";
import { PettySheetUpload } from "./form";

export const dynamic = "force-dynamic";

export default async function PettySheetUploadPage({ searchParams }: { searchParams: Promise<{ replaces?: string }> }) {
  const email = await requireUser();
  if (!preparesPettySheets(email)) redirect(homeFor(email));
  const q = await searchParams;
  const replaces = /^[a-f0-9]{16}$/.test(q.replaces || "") ? String(q.replaces) : "";
  return (
    <Shell title={replaces ? "Upload the corrected sheet" : "Upload Excel Sheet"} email={email}>
      <p className="text-sm">
        <Link href={PETTY_SHEETS_PAGE} className="text-muted-foreground underline">Back to petty cash sheets</Link>
        {" · "}
        <a href={`${PETTY_SHEETS_PAGE}/template`} className="underline">Download template</a>
      </p>
      <p className="mt-2 text-sm text-muted-foreground">To add bill photos, send the sheet first, then open it and choose Edit entries and photos.</p>
      <PettySheetUpload replaces={replaces} />
    </Shell>
  );
}
