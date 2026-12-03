// Compact amber notice shown at the top of a page when a live loader is serving its bundled snapshot.
// Renders nothing when there is no text.
export function FallbackNote({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <div role="status" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {text}
    </div>
  );
}
