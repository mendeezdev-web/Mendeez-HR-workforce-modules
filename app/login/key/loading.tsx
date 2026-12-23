import { LoadingStatus } from "@/components/loading/loading-status";

// No sidebar or header on this step, so this is only the spinner in the middle of the same column.
export default function Loading() {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-sm items-center justify-center px-6 py-12">
      <LoadingStatus text="Loading…" />
    </main>
  );
}
