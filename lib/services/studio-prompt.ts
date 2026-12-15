// Creative Studio: the words sent to a video model for a clip. No server-only code here, so the screen can show
// and copy the same words (for making the clip in another tool).
import { STUDIO_CAMERAS, STUDIO_MOVES } from "@/lib/constants";

/** The words for the video model: how the model moves, how the camera moves, and what must not change. */
export function clipPrompt(movement: string, camera: string, note: string): string {
  const move = STUDIO_MOVES.find((m) => m.key === movement) ?? STUDIO_MOVES[0];
  const cam = STUDIO_CAMERAS.find((c) => c.key === camera) ?? STUDIO_CAMERAS[0];
  return [
    "A fashion video clip that starts exactly from this picture.",
    move.say,
    cam.say,
    note.trim() ? `Also: ${note.trim().slice(0, 400)}.` : "",
    "Keep the person's face, hair and body, and the outfit's colour, print, cut and details exactly as in the picture for the whole clip.",
    "Real, natural movement at normal speed, realistic fabric movement, one continuous shot with no cuts. No text, captions, logos or watermark.",
  ]
    .filter(Boolean)
    .join(" ");
}
