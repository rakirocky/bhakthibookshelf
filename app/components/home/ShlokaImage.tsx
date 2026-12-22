"use client";

import { useEffect, useRef, useState } from "react";

import { track } from "@/app/lib/analytics/track";

export interface ShlokaCard {
  /** e.g. "ಇಂದಿನ ಶ್ಲೋಕ" or the festival greeting */
  heading: string;
  headingEn: string;
  /** verse lines, already in Kannada script */
  lines: string[];
  source: string;
  meaningKn: string;
  meaningEn: string;
  /** "22 December 2026" */
  date: string;
}

const W = 1080;
const H = 1920;

/** the real family name behind a next/font CSS variable */
function fontVar(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** wrap text to a width; Kannada wraps at spaces like English */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/[ \t]+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        out.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function draw(card: ShlokaCard): Promise<Blob> {
  const serifKn = fontVar("--font-heading-kn", "'Noto Serif Kannada'");
  const sansKn = fontVar("--font-body-kn", "'Noto Sans Kannada'");
  const head = fontVar("--font-heading", "Georgia");
  const body = fontVar("--font-body", "sans-serif");
  // make sure the web fonts are ready before drawing with them
  await Promise.all(
    [`600 60px ${serifKn}`, `400 40px ${sansKn}`, `400 60px ${head}`, `400 36px ${body}`].map((f) =>
      document.fonts.load(f, "ಕನ್ನಡ Aa").catch(() => undefined)
    )
  );

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;

  // saffron background with a soft glow
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#fff7e6");
  bg.addColorStop(0.55, "#fde9c4");
  bg.addColorStop(1, "#f9cf8a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 520, 40, W / 2, 520, 760);
  glow.addColorStop(0, "rgba(234,88,12,0.20)");
  glow.addColorStop(1, "rgba(234,88,12,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const mandala = await loadImage("/images/mandala.svg");
  if (mandala) {
    ctx.globalAlpha = 0.16;
    ctx.drawImage(mandala, W / 2 - 480, 140, 960, 960);
    ctx.globalAlpha = 1;
  }

  // double border
  ctx.strokeStyle = "#d97706";
  ctx.lineWidth = 6;
  ctx.strokeRect(36, 36, W - 72, H - 72);
  ctx.strokeStyle = "rgba(194,65,12,0.45)";
  ctx.lineWidth = 2;
  ctx.strokeRect(54, 54, W - 108, H - 108);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // heading
  let y = 200;
  ctx.fillStyle = "#c2410c";
  ctx.font = `600 64px ${serifKn}`;
  for (const l of wrap(ctx, card.heading, W - 200)) {
    ctx.fillText(l, W / 2, y);
    y += 82;
  }
  ctx.fillStyle = "#9a3412";
  ctx.font = `400 38px ${head}`;
  ctx.fillText(card.headingEn, W / 2, y);
  y += 40;

  // divider
  ctx.strokeStyle = "#d97706";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 140, y + 10);
  ctx.lineTo(W / 2 + 140, y + 10);
  ctx.stroke();
  y += 60;

  // Middle block (verse, source, meanings): pick the largest sizes that
  // fit between the divider and the footer, then centre it vertically.
  const top = y;
  const bottom = H - 400;
  let size = 64;
  let ms = 40;
  let verse: string[] = [];
  let kn: string[] = [];
  let en: string[] = [];
  const blockHeight = () => verse.length * size * 1.55 + 86 + (kn.length + en.length) * ms * 1.5 + 30;
  for (;;) {
    ctx.font = `600 ${size}px ${serifKn}`;
    verse = card.lines.flatMap((l) => wrap(ctx, l, W - 220));
    ctx.font = `400 ${ms}px ${sansKn}`;
    kn = wrap(ctx, card.meaningKn, W - 220);
    ctx.font = `400 ${ms - 2}px ${body}`;
    en = wrap(ctx, card.meaningEn, W - 220);
    if (blockHeight() <= bottom - top || size <= 36) break;
    size -= 2;
    if (ms > 28) ms -= 1;
  }
  y = top + Math.max(0, (bottom - top - blockHeight()) / 2) + size;

  ctx.fillStyle = "#7c2d12";
  ctx.font = `600 ${size}px ${serifKn}`;
  for (const l of verse) {
    ctx.fillText(l, W / 2, y);
    y += size * 1.55;
  }
  y += 6;
  ctx.fillStyle = "#9a3412";
  ctx.font = `400 34px ${sansKn}`;
  ctx.fillText(`— ${card.source}`, W / 2, y);
  y += 80;

  ctx.fillStyle = "#3f2a1d";
  ctx.font = `400 ${ms}px ${sansKn}`;
  for (const l of kn) {
    ctx.fillText(l, W / 2, y);
    y += ms * 1.5;
  }
  y += 30;
  ctx.fillStyle = "#57534e";
  ctx.font = `italic 400 ${ms - 2}px ${body}`;
  for (const l of en) {
    ctx.fillText(l, W / 2, y);
    y += ms * 1.5;
  }

  // footer: logo + name + where to get it
  const fy = H - 330;
  ctx.fillStyle = "rgba(124,45,18,0.92)";
  ctx.beginPath();
  ctx.roundRect(90, fy, W - 180, 230, 28);
  ctx.fill();
  const logo = await loadImage("/images/logo-v4.png");
  if (logo) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(126, fy + 35, 160, 160, 24);
    ctx.clip();
    ctx.drawImage(logo, 126, fy + 35, 160, 160);
    ctx.restore();
  }
  ctx.textAlign = "left";
  ctx.fillStyle = "#fff7e6";
  ctx.font = `400 52px ${head}`;
  ctx.fillText("Bhakthi Bookshelf", 320, fy + 92);
  ctx.fillStyle = "#fde68a";
  ctx.font = `400 32px ${sansKn}`;
  ctx.fillText("ಭಕ್ತಿ ಬುಕ್‌ಶೆಲ್ಫ್ · Google Play", 320, fy + 144);
  ctx.fillStyle = "#fff7e6";
  ctx.font = `400 30px ${body}`;
  ctx.fillText("bhakthibookshelf.in", 320, fy + 192);

  ctx.textAlign = "center";
  ctx.fillStyle = "#9a3412";
  ctx.font = `400 28px ${body}`;
  ctx.fillText(card.date, W / 2, H - 62);

  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png")
  );
}

/**
 * "Share as image" for the daily shloka — draws a 1080×1920 picture
 * (WhatsApp status size) in the browser and opens the phone's share
 * sheet, or downloads it where sharing files isn't possible. Website
 * only for now (data-no-native): the app's WebView can't share files.
 */
export default function ShlokaImage({ card, label, labels }: {
  card: ShlokaCard;
  label: string;
  labels: { share: string; download: string; close: string; making: string; hint: string };
}) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const blob = useRef<Blob | null>(null);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  async function make() {
    setOpen(true);
    if (blob.current) return;
    try {
      const b = await draw(card);
      blob.current = b;
      setUrl(URL.createObjectURL(b));
      const file = new File([b], "shloka.png", { type: "image/png" });
      setCanShare(!!navigator.canShare?.({ files: [file] }));
    } catch (e) {
      console.error("[shloka-image]", e);
      setOpen(false);
    }
  }

  async function share() {
    if (!blob.current) return;
    const file = new File([blob.current], "bhakthi-shloka.png", { type: "image/png" });
    track("share", { method: "image", content_type: "shloka" });
    try {
      await navigator.share({ files: [file], text: "https://bhakthibookshelf.in" });
    } catch {
      // cancelled
    }
  }

  return (
    <>
      <button type="button" className="share-book__btn shloka-image__btn" onClick={make} data-no-native>
        🖼️ {label}
      </button>
      {open && (
        <div className="shloka-image" role="dialog" aria-modal="true" aria-label={label}>
          <div className="shloka-image__scrim" onClick={() => setOpen(false)} />
          <div className="shloka-image__panel">
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={card.heading} className="shloka-image__img" />
            ) : (
              <p className="shloka-image__making">{labels.making}</p>
            )}
            <p className="shloka-image__hint">{labels.hint}</p>
            <div className="shloka-image__actions">
              {canShare && (
                <button type="button" className="btn btn-primary" onClick={share} disabled={!url}>
                  {labels.share}
                </button>
              )}
              {url && (
                <a
                  className={canShare ? "btn btn-secondary" : "btn btn-primary"}
                  href={url}
                  download="bhakthi-shloka.png"
                  onClick={() => track("share", { method: "download", content_type: "shloka" })}
                >
                  {labels.download}
                </a>
              )}
              <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
                {labels.close}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
