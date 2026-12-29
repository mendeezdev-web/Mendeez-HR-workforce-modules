import { Alert, AlertDescription } from "@/components/ui/alert";
import { requireModule } from "@/lib/access";
import { isViewOnlyLogin } from "@/lib/session";

export default async function CreativeLayout({ children }: { children: React.ReactNode }) {
  const email = await requireModule("creative");
  if (!isViewOnlyLogin(email)) return children;
  return (
    <>
      <Alert role="status" className="rounded-none border-0 border-b px-4 py-2">
        <AlertDescription>Your login can look at the creative pages. Nothing you change here is saved.</AlertDescription>
      </Alert>
      {children}
    </>
  );
}
