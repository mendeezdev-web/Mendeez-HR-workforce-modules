import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { homeFor } from "@/lib/access";
import { PETTY_SHEETS_PAGE } from "@/lib/constants";
import { pktToday } from "@/lib/services/dates";
import { preparesPettySheets } from "@/lib/services/petty-sheets";
import { requireUser } from "@/lib/session";
import { PettyEditor } from "../editor";

export const dynamic = "force-dynamic";
// Reading a bill photo is a vision call inside this page's server action.
export const maxDuration = 60;

export default async function NewPettySheetPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const email = await requireUser();
  if (!preparesPettySheets(email)) redirect(homeFor(email));
  const picture = (await searchParams).from === "picture";
  return (
    <Shell title={picture ? "Add petty cash entries from a picture" : "Add petty cash entries"} email={email}>
      <p className="text-sm"><Link href={PETTY_SHEETS_PAGE} className="text-muted-foreground underline">Back to petty cash sheets</Link></p>
      <PettyEditor today={pktToday()} picture={picture} />
    </Shell>
  );
}
