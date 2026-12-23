"use client";
// The voice note on Feedback: record up to FEEDBACK_VOICE_MAX_S seconds in any language, and Gemini writes it out in
// English into the feedback box (app/api/feedback/transcribe). Phones record in different formats (Chrome webm, iPhone
// mp4), so the recording is decoded here and sent as 16 kHz mono WAV, which Gemini always reads. The audio is not kept.
import { FEEDBACK_VOICE_MAX_S } from "@/lib/constants";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LoaderCircle, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";

type Phase = "idle" | "recording" | "working";

const RATE = 16000;

function wav(samples: Float32Array, rate: number): Blob {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  out.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  str(36, "data");
  out.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([out], { type: "audio/wav" });
}

async function toWav(recorded: Blob): Promise<Blob> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await recorded.arrayBuffer());
    const frames = Math.max(1, Math.ceil(decoded.duration * RATE));
    const offline = new OfflineAudioContext(1, frames, RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const mono = await offline.startRendering();
    return wav(mono.getChannelData(0), RATE);
  } finally {
    void ctx.close();
  }
}

/** `target`: the id of the feedback box the English text goes into; `languageField`: the hidden input for the language. */
export function FeedbackVoice({ target, languageField }: { target: string; languageField: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | null>(null);
  // false on the server and in browsers that cannot record; read after hydration so both renders agree
  const supported = useSyncExternalStore(
    () => () => {},
    () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined",
    () => false,
  );

  useEffect(() => () => {
    if (timer.current) window.clearInterval(timer.current);
    rec.current?.stream.getTracks().forEach((t) => t.stop());
  }, []);

  async function send(recorded: Blob) {
    setPhase("working");
    try {
      const body = await toWav(recorded);
      const res = await fetch("/api/feedback/transcribe", { method: "POST", headers: { "Content-Type": "audio/wav" }, body });
      const out = (await res.json().catch(() => null)) as { ok?: boolean; english?: string; language?: string; error?: string } | null;
      if (!out?.ok || !out.english) throw new Error(out?.error || "The voice note could not be written out. Try again, or type it.");
      const box = document.getElementById(target) as HTMLTextAreaElement | null;
      if (box) {
        box.value = box.value.trim() ? `${box.value.trim()}\n\n${out.english}` : out.english;
        box.dispatchEvent(new Event("input", { bubbles: true }));
        box.focus();
      }
      const lang = document.getElementById(languageField) as HTMLInputElement | null;
      if (lang) lang.value = out.language || "English";
      setNote(`Written out in English${out.language && out.language !== "English" ? ` from ${out.language}` : ""}. Check it, change anything, then press Send.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The voice note could not be written out.");
    } finally {
      setPhase("idle");
    }
  }

  async function start() {
    setError("");
    setNote("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timer.current) window.clearInterval(timer.current);
        void send(new Blob(chunks.current, { type: r.mimeType || "audio/webm" }));
      };
      rec.current = r;
      r.start();
      setSeconds(0);
      setPhase("recording");
      const began = Date.now();
      timer.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - began) / 1000);
        setSeconds(s);
        if (s >= FEEDBACK_VOICE_MAX_S && r.state === "recording") r.stop();
      }, 250);
    } catch {
      setError("The microphone could not be opened. Allow the microphone for this site in the browser, then try again.");
    }
  }

  function stop() {
    if (rec.current?.state === "recording") rec.current.stop();
  }

  if (!supported) return null;
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {phase === "recording" ? (
          <Button type="button" variant="destructive" onClick={stop}>
            <Square /> Stop ({seconds}s of {FEEDBACK_VOICE_MAX_S}s)
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={start} disabled={phase === "working"}>
            {phase === "working" ? <LoaderCircle className="animate-spin" aria-hidden /> : <Mic />} {phase === "working" ? "Writing it out…" : "Record a voice note"}
          </Button>
        )}
        <span className="text-sm text-muted-foreground">Speak in any language; it is written out in English.</span>
      </div>
      {note ? <p className="text-sm text-emerald-700 dark:text-emerald-400">{note}</p> : null}
      {error ? <p className="text-sm text-red-700 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
