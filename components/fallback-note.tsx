import { Alert, AlertDescription } from "@/components/ui/alert";

// Compact amber notice shown at the top of a page when a live loader is serving its bundled snapshot.
// Renders nothing when there is no text.
export function FallbackNote({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <Alert variant="warning" role="status" className="mt-4 border-amber-300 px-3">
      <AlertDescription className="text-inherit">{text}</AlertDescription>
    </Alert>
  );
}
