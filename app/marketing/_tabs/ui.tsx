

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
