import { LoadingStatus } from "@/components/loading/loading-status";

// The sign-in page has no sidebar or header: the same two halves, with the spinner where the form goes.
export default function Loading() {
  return (
    <main className="grid min-h-svh w-full bg-background lg:grid-cols-2">
      <div className="hidden bg-black lg:block" aria-hidden="true" />
      <div className="flex items-center justify-center px-6 py-12">
        <LoadingStatus text="Loading…" />
      </div>
    </main>
  );
}
