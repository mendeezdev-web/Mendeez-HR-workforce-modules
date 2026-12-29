import Link from "next/link";
import { NO_PAY_NOTE, READ_ONLY_MODULE_NOTE, READ_ONLY_NOTE, READ_ONLY_ROLE_NOTE } from "@/lib/constants";
import { homeFor } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

// Where a save is sent when the login may look but not change: a shop login while shop logins are read-only
// (lib/session.ts), or a read-only role on a money or pay record (requireWrite in lib/access.ts). Nothing was saved.
export default async function ReadOnlyPage({ searchParams }: { searchParams: Promise<{ why?: string; m?: string }> }) {
  const email = await requireUser();
  const q = await searchParams;
  const role = q.why === "role";
  const pay = q.why === "pay";
  const closed = q.why === "module";
  return (
    <main className="mx-auto max-w-xl p-6">
      <Card>
        <CardHeader>
          <CardTitle>{pay ? "This page is not open to your login" : "Nothing was saved"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p>{pay ? NO_PAY_NOTE : closed ? READ_ONLY_MODULE_NOTE : role ? READ_ONLY_ROLE_NOTE : READ_ONLY_NOTE}</p>
          {role || pay ? null : <p className="text-muted-foreground">You can still open every screen here to look at the numbers.</p>}
          <Link href={homeFor(email)} className="inline-block font-medium underline underline-offset-4">
            Back to my screens
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
