import { FEEDBACK_VOICE_MAX_BYTES, FEEDBACK_VOICE_PER_HOUR, FEEDBACK_VOICE_PROMPT, READ_ONLY_ROLE_NOTE } from "@/lib/constants";
import { geminiGenerate } from "@/lib/api/gemini";
import { isViewOnlyLogin, sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Feedback voice notes: the browser sends a short WAV recording (16 kHz mono, made on the phone from what it recorded),
// Gemini writes it out in English, and the text goes back into the feedback box for the person to check before sending.
// The audio is not stored. Any signed-in login may use it, up to FEEDBACK_VOICE_PER_HOUR an hour.
const recent = new Map<string, number[]>();

export async function POST(req: Request) {
  const email = await sessionEmail();
  if (!email) return Response.json({ ok: false, error: "Sign in again, then try." }, { status: 401 });
  if (isViewOnlyLogin(email)) return Response.json({ ok: false, error: READ_ONLY_ROLE_NOTE }, { status: 403 });
  const now = Date.now();
  const mine = (recent.get(email) || []).filter((t) => now - t < 3_600_000);
  if (mine.length >= FEEDBACK_VOICE_PER_HOUR) return Response.json({ ok: false, error: "Too many voice notes this hour. Type it, or try again later." }, { status: 429 });
  const type = (req.headers.get("content-type") || "").split(";")[0].trim();
  if (type !== "audio/wav") return Response.json({ ok: false, error: "The recording was not in the expected format." }, { status: 415 });
  const audio = Buffer.from(await req.arrayBuffer());
  if (audio.length < 2000) return Response.json({ ok: false, error: "The recording is empty. Hold the phone closer and try again." }, { status: 400 });
  if (audio.length > FEEDBACK_VOICE_MAX_BYTES) return Response.json({ ok: false, error: "The recording is too long." }, { status: 413 });
  recent.set(email, [...mine, now]);
  try {
    const raw = await geminiGenerate({
      system: FEEDBACK_VOICE_PROMPT,
      user: "Write out this voice note in English.",
      images: [{ mediaType: "audio/wav", data: audio.toString("base64") }],
      json: true,
      maxTokens: 1500,
      timeoutMs: 50_000,
    });
    const out = JSON.parse(raw.replace(/^```(?:json)?|```$/g, "").trim()) as { language?: unknown; heard?: unknown; english?: unknown };
    const english = String(out.english || "").trim().slice(0, 2000);
    const language = String(out.language || "").trim().slice(0, 40);
    if (out.heard === false || !english) return Response.json({ ok: false, error: english || "Nothing could be heard. Try again in a quieter place." }, { status: 422 });
    return Response.json({ ok: true, english, language });
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    console.warn("[feedback] voice note not written out:", code);
    const error = code === "missing-key" ? "Voice notes are not set up on this server (GEMINI_API_KEY)." : "The voice note could not be written out. Try again, or type it.";
    return Response.json({ ok: false, error }, { status: 502 });
  }
}
