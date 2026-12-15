"use client";

import { STUDIO_AD_SIZES } from "@/lib/constants";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chips, Field } from "@/components/studio/ui";

type Settings = { size: string; headline: string; line: string; button: string; logo: boolean; place: "bottom" | "top"; tone: "light" | "dark"; shiftX: number; shiftY: number };

const PLACES = [{ key: "bottom", label: "Text at the bottom" }, { key: "top", label: "Text at the top" }] as const;
const TONES = [{ key: "light", label: "White text" }, { key: "dark", label: "Black text" }] as const;
const LOGO = [{ key: "on", label: "Logo on" }, { key: "off", label: "Logo off" }] as const;

/** Splits text into lines that fit `width`, at most `max` lines; the last line ends with "…" when text is cut. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(next).width <= width) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  kept[max - 1] = `${kept[max - 1].replace(/[\s.,]+$/, "")}…`;
  return kept;
}

/** Draws text with wide letter spacing (the Mendeez wordmark), centred on `cx`. */
function spaced(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, gap: number) {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  let x = cx - (widths.reduce((a, b) => a + b, 0) + gap * (text.length - 1)) / 2;
  ctx.textAlign = "left";
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += widths[i] + gap;
  });
}

function draw(canvas: HTMLCanvasElement, img: HTMLImageElement, s: Settings, font: string) {
  const size = STUDIO_AD_SIZES.find((x) => x.key === s.size) ?? STUDIO_AD_SIZES[0];
  const W = size.width;
  const H = size.height;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // The picture fills the ad; the two sliders choose which part shows when it has to be cut.
  const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, (W - w) * (s.shiftX / 100), (H - h) * (s.shiftY / 100), w, h);

  const ink = s.tone === "light" ? "#ffffff" : "#111111";
  const shade = s.tone === "light" ? "0,0,0" : "255,255,255";
  const u = W / 1080;
  const pad = 64 * u;
  const hasText = !!(s.headline.trim() || s.line.trim() || s.button.trim());

  // A soft shade behind the text so it reads on any picture.
  if (hasText) {
    const band = H * 0.42;
    const g = s.place === "bottom" ? ctx.createLinearGradient(0, H - band, 0, H) : ctx.createLinearGradient(0, band, 0, 0);
    g.addColorStop(0, `rgba(${shade},0)`);
    g.addColorStop(1, `rgba(${shade},0.72)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, s.place === "bottom" ? H - band : 0, W, band);
  }
  if (s.logo) {
    const band = H * 0.16;
    const top = s.place === "bottom" || !hasText;
    const g = top ? ctx.createLinearGradient(0, band, 0, 0) : ctx.createLinearGradient(0, H - band, 0, H);
    g.addColorStop(0, `rgba(${shade},0)`);
    g.addColorStop(1, `rgba(${shade},0.45)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, top ? 0 : H - band, W, band);
    ctx.fillStyle = ink;
    ctx.font = `700 ${34 * u}px ${font}`;
    ctx.textBaseline = "middle";
    spaced(ctx, "MENDEEZ", W / 2, top ? pad + 10 * u : H - pad - 10 * u, 16 * u);
  }
  if (!hasText) return;

  ctx.fillStyle = ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const headSize = 76 * u;
  const lineSize = 40 * u;
  const btnSize = 34 * u;
  ctx.font = `700 ${headSize}px ${font}`;
  const head = s.headline.trim() ? wrap(ctx, s.headline, W - pad * 2, 2) : [];
  const btnH = s.button.trim() ? btnSize * 2.3 : 0;
  const block = head.length * headSize * 1.12 + (s.line.trim() ? lineSize * 1.5 : 0) + (btnH ? btnH + 26 * u : 0);
  let y = s.place === "bottom" ? H - pad - block : pad;
  for (const text of head) {
    y += headSize;
    ctx.font = `700 ${headSize}px ${font}`;
    ctx.fillText(text, pad, y);
    y += headSize * 0.12;
  }
  if (s.line.trim()) {
    ctx.font = `400 ${lineSize}px ${font}`;
    y += lineSize * 1.25;
    ctx.fillText(wrap(ctx, s.line, W - pad * 2, 1)[0] ?? "", pad, y);
    y += lineSize * 0.25;
  }
  if (btnH) {
    y += 26 * u;
    ctx.font = `700 ${btnSize}px ${font}`;
    const label = s.button.trim().toUpperCase().slice(0, 24);
    const bw = ctx.measureText(label).width + btnSize * 2.2;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.roundRect(pad, y, bw, btnH, btnH / 2);
    ctx.fill();
    ctx.fillStyle = s.tone === "light" ? "#111111" : "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(label, pad + btnSize * 1.1, y + btnH / 2 + 2 * u);
  }
}

/**
 * Turns a frame's picture into a finished photo ad: pick the ad size, add the headline, a price line, a button and
 * the logo, and download it. Everything is drawn in the browser; nothing is saved on the server.
 */
export function PhotoAd({ src, fileBase, product }: { /** The picture in use for the frame. */ src: string; /** Start of the downloaded file's name. */ fileBase: string; /** The outfit's name, offered as the first headline. */ product: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [s, setS] = useState<Settings>({ size: STUDIO_AD_SIZES[0].key, headline: product, line: "", button: "Shop now", logo: true, place: "bottom", tone: "light", shiftX: 50, shiftY: 20 });
  const set = (patch: Partial<Settings>) => setS((old) => ({ ...old, ...patch }));

  useEffect(() => {
    let live = true;
    const image = new Image();
    image.onload = () => { if (live) setImg(image); };
    image.onerror = () => { if (live) setFailed(true); };
    image.src = src;
    return () => { live = false; };
  }, [src]);

  useEffect(() => {
    if (canvas.current && img) draw(canvas.current, img, s, getComputedStyle(document.body).fontFamily || "Arial, sans-serif");
  }, [img, s]);

  function download() {
    canvas.current?.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${fileBase}-ad-${s.size.replace(":", "x")}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, "image/jpeg", 0.92);
  }

  const size = STUDIO_AD_SIZES.find((x) => x.key === s.size) ?? STUDIO_AD_SIZES[0];
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="grid content-start justify-items-center gap-2">
        {failed ? (
          <p className="text-destructive" role="alert">The picture could not be loaded for the ad. Reload the page and try again.</p>
        ) : (
          <canvas ref={canvas} aria-label="Preview of the photo ad" className={`max-h-[30rem] max-w-full rounded-lg bg-muted ${img ? "" : "animate-pulse"}`} style={{ aspectRatio: `${size.width} / ${size.height}`, width: "auto", height: "30rem" }} />
        )}
        <p className="text-xs text-muted-foreground tabular-nums">{size.width} × {size.height} pixels</p>
      </div>

      <div className="grid content-start gap-4">
        <div className="grid gap-1.5">
          <p className="text-sm leading-none font-medium">Ad size</p>
          <Chips label="Ad size" options={STUDIO_AD_SIZES} value={s.size} onPick={(key) => set({ size: key })} />
        </div>
        <Field id="ad-headline" label="Headline">
          <Input id="ad-headline" value={s.headline} maxLength={70} placeholder="Winter Polo Collection" onChange={(e) => set({ headline: e.target.value })} />
        </Field>
        <Field id="ad-line" label="Second line (price or offer)">
          <Input id="ad-line" value={s.line} maxLength={60} placeholder="Rs. 2,990 · Free delivery" onChange={(e) => set({ line: e.target.value })} />
        </Field>
        <Field id="ad-button" label="Button (empty for none)">
          <Input id="ad-button" value={s.button} maxLength={24} placeholder="Shop now" onChange={(e) => set({ button: e.target.value })} />
        </Field>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <Chips label="Where the text goes" options={PLACES} value={s.place} onPick={(key) => set({ place: key as Settings["place"] })} />
          <Chips label="Text colour" options={TONES} value={s.tone} onPick={(key) => set({ tone: key as Settings["tone"] })} />
          <Chips label="Logo" options={LOGO} value={s.logo ? "on" : "off"} onPick={(key) => set({ logo: key === "on" })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="ad-shift-y" label="Move picture up or down">
            <input id="ad-shift-y" type="range" min={0} max={100} value={s.shiftY} onChange={(e) => set({ shiftY: Number(e.target.value) })} className="w-full accent-foreground" />
          </Field>
          <Field id="ad-shift-x" label="Move picture left or right">
            <input id="ad-shift-x" type="range" min={0} max={100} value={s.shiftX} onChange={(e) => set({ shiftX: Number(e.target.value) })} className="w-full accent-foreground" />
          </Field>
        </div>
        <Button size="lg" disabled={!img} onClick={download}>Download photo ad</Button>
        <p className="text-xs text-muted-foreground">Make one for each size you need: feed, story and square. Check the price and spelling before it goes into an ad.</p>
      </div>
    </div>
  );
}
