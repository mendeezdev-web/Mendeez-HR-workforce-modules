export const CARD = "rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4";
export const SELECT = "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30";
export const SECTION = "mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground";
export const TABLE_WRAP = "mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto";

export const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

// Result of the last save or delete, passed back through the URL by the server actions.
export function Notice({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  return (
    <p
      className={`mt-4 rounded-xl p-3 text-sm ring-1 ${
        error ? "bg-red-50 text-red-800 ring-red-300" : "bg-emerald-50 text-emerald-800 ring-emerald-300"
      }`}
    >
      {error || ok}
    </p>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`grid gap-1 text-xs text-muted-foreground ${className ?? ""}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}
