import { BEFORE_CLOSE } from "@/lib/constants";
import { Alert, AlertDescription } from "@/components/ui/alert";

/** Goes above every profit figure that comes from the ledger. lib/finance/ledger-warning.test.ts fails for a screen without it. */
export function LedgerWarning({ more = "", className = "mt-3" }: { more?: string; className?: string }) {
  return (
    <Alert variant="warning" className={className}>
      <AlertDescription className="text-inherit"><strong>Before month-end close.</strong> {BEFORE_CLOSE}{more ? ` ${more}` : ""}</AlertDescription>
    </Alert>
  );
}
