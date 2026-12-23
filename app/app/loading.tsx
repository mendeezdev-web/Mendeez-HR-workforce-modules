import { LoadingStatus } from "@/components/loading/loading-status";

// The phone home has no sidebar or header, so this is only the spinner on the same dark page.
export default function Loading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-5 text-white">
      <LoadingStatus text="Loading…" className="text-neutral-400" />
    </main>
  );
}
