import { Alert, AlertDescription } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { cn } from "cn";

export const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export function money(n: number | null | undefined) {
  return n == null ? "—" : "Rs " + pkr.format(Math.round(n));
}

// Result of the last save or delete, passed back through the URL by the server actions.
export function Notice({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  return (
    <Alert variant={error ? "error" : "success"} className="mt-4 rounded-xl p-3">
      <AlertDescription className="text-inherit">{error || ok}</AlertDescription>
    </Alert>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <Label className={cn("grid items-stretch gap-1 text-xs leading-normal font-normal text-muted-foreground", className)}>
      <span>{label}</span>
      {children}
    </Label>
  );
}
