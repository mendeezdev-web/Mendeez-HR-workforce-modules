import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function HrPage() {
  const email = await requireUser();
  return (
    <Shell title="HR" email={email}>
      <p className="text-sm text-muted-foreground">
        There is no live HR connection. The April payroll file stays on the old dashboard and is not shown here. Bank accounts and CNIC are not on this page.
      </p>
    </Shell>
  );
}
