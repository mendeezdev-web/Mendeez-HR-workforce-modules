import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

/**
 * The loading screen shown in the content area while a page's live numbers are read. The sidebar stays visible
 * around it. Each heavy page folder has a one-line loading.tsx that renders this with the page's title, so the
 * header is already right when the page opens and only the figures are still coming.
 */
export function PageLoading({ title }: { title?: string }) {
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
        <SidebarTrigger />
        <Separator orientation="vertical" className="h-4" />
        {title ? (
          <h1 className="font-heading text-base font-semibold tracking-tight">{title}</h1>
        ) : (
          <div className="h-4 w-28 animate-pulse rounded bg-muted" />
        )}
      </header>
      <div className="flex w-full flex-1 flex-col gap-4 p-6" role="status" aria-live="polite">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
          Loading live numbers…
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-card ring-1 ring-foreground/10" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl bg-card ring-1 ring-foreground/10" />
      </div>
    </>
  );
}
