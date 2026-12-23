import { LoadingStatus } from "@/components/loading/loading-status";

// This page is one card with no header, so this is only the spinner where the card will be.
export default function Loading() {
  return (
    <main className="mx-auto flex w-full max-w-xl justify-center p-6">
      <LoadingStatus text="Loading…" />
    </main>
  );
}
