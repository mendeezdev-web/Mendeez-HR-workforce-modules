import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { homeFor } from "@/lib/access";
import { PETTY_SHEETS_PAGE } from "@/lib/constants";
import { pktToday } from "@/lib/services/dates";
import { changesPettySheet, preparesPettySheets, readPettySheet, seesPettySheet } from "@/lib/services/petty-sheets";
import { requireUser } from "@/lib/session";
import { PettyEditor } from "../../editor";

export const dynamic = "force-dynamic";
// Reading a bill photo is a vision call inside this page's server action.
export const maxDuration = 60;

export default async function EditPettySheetPage({ params }: { params: Promise<{ id: string }> }) {
  const email = await requireUser();
  if (!preparesPettySheets(email)) redirect(homeFor(email));
  const { id } = await params;
  const sheet = await readPettySheet(id);
  if (!sheet || !seesPettySheet(email, sheet)) notFound();
  if (!changesPettySheet(email, sheet)) redirect(`${PETTY_SHEETS_PAGE}/${sheet.id}`);
  return (
    <Shell title="Edit petty cash sheet" email={email}>
      <p className="text-sm"><Link href={`${PETTY_SHEETS_PAGE}/${sheet.id}`} className="text-muted-foreground underline">Back to {sheet.file_name}</Link></p>
      <PettyEditor today={pktToday()} sheet={{ id: sheet.id, seen: sheet.history.length, lines: sheet.lines }} />
    </Shell>
  );
}
