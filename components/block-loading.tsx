/** The placeholder a block shows until its own numbers are in (inside a Suspense boundary). */
export function BlockLoading({ label }: { label: string }) {
  return (
    <div className="mt-6" role="status" aria-live="polite">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
        Loading {label.toLowerCase()}…
      </p>
      <div className="mt-2 h-28 animate-pulse rounded-xl bg-card ring-1 ring-foreground/10" />
    </div>
  );
}
