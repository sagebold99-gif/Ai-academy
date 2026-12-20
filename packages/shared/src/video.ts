/**
 * Track C stage C2: news videos (9:16) and Instagram Reels. Pure functions shared by the
 * admin console (caption preview and limits) and services/content (cards, captions, checks).
 */
import { cleanHashtags, stripUrls, wrapText } from "./brand.js";

/** One render fits Instagram Reels and YouTube Shorts. */
export const VIDEO = { width: 1080, height: 1920, fps: 30 } as const;

export const REEL_LIMITS = {
  caption: 2200,
  /** Instagram allows 30; we cap lower so captions stay readable. */
  hashtags: 10,
  /** Our target is 20 to 59 seconds; anything outside 10 to 90 fails the check. */
  minSeconds: 10,
  maxSeconds: 90,
  /** Supabase's free plan takes 50 MB per file; Instagram allows 300 MB. */
  maxBytes: 45 * 1024 * 1024,
  /** Instagram: VBR up to 25 Mbps. */
  maxBitrate: 25_000_000,
  headline: 60,
  point: 110,
} as const;

/** Areas the apps cover with buttons and text: keep words out of them. */
export const SAFE_AREA = { top: 220, bottom: 1920 - 400, left: 90, right: 1080 - 170 } as const;

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const HEX = /^#[0-9a-fA-F]{6}$/;
const FONT = "DejaVu Sans, Liberation Sans, Arial, Helvetica, sans-serif";

export type SlideInput =
  | { kind: "title"; label: string; headline: string }
  | { kind: "point"; index: number; total: number; text: string }
  | { kind: "end"; line: string; cta: string };

export type SlideBrand = { academyName: string; color: string; footer?: string | null };

/**
 * One 1080x1920 card. Text stays inside SAFE_AREA and above the word captions,
 * which sit between y=1240 and y=1480.
 */
export function slideSvg(slide: SlideInput, brand: SlideBrand): string {
  const color = HEX.test(brand.color) ? brand.color : "#4F46E5";
  const W = VIDEO.width;
  const H = VIDEO.height;
  const x = SAFE_AREA.left;
  const lines = (ls: string[], y0: number, step: number, size: number, weight: number, opacity = 1) =>
    ls
      .map((l, i) => `<text x="${x}" y="${Math.round(y0 + i * step)}" font-size="${size}" font-weight="${weight}" fill="#ffffff" fill-opacity="${opacity}">${xml(l)}</text>`)
      .join("");
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="#0f172a"/></linearGradient></defs>`,
    `<rect width="100%" height="100%" fill="url(#g)"/>`,
    `<circle cx="980" cy="420" r="330" fill="#ffffff" fill-opacity="0.05"/>`,
    `<circle cx="80" cy="1700" r="260" fill="#ffffff" fill-opacity="0.04"/>`,
    `<text x="${x}" y="${SAFE_AREA.top + 50}" font-size="42" font-weight="700" fill="#ffffff">${xml(wrapText(brand.academyName, 30, 1)[0] ?? "")}</text>`,
  ];

  if (slide.kind === "title") {
    const label = slide.label.toUpperCase().slice(0, 24);
    parts.push(
      `<rect x="${x}" y="${SAFE_AREA.top + 110}" rx="30" width="${Math.max(220, label.length * 25 + 64)}" height="60" fill="#ffffff" fill-opacity="0.16"/>`,
      `<text x="${x + 32}" y="${SAFE_AREA.top + 152}" font-size="32" font-weight="700" letter-spacing="3" fill="#ffffff">${xml(label)}</text>`,
    );
    // About 0.62 em per bold character: 16 characters at 92 px fit the 820 px text width.
    const big = wrapText(slide.headline, 16, 5);
    const head = big.length <= 4 ? big : wrapText(slide.headline, 20, 6);
    const size = big.length <= 4 ? 92 : 74;
    parts.push(lines(head, 560, size * 1.16, size, 800));
  } else if (slide.kind === "point") {
    parts.push(
      `<text x="${x}" y="560" font-size="150" font-weight="800" fill="#ffffff" fill-opacity="0.22">${slide.index}</text>`,
      `<text x="${x + 120}" y="530" font-size="34" font-weight="600" fill="#ffffff" fill-opacity="0.7">${slide.index} of ${slide.total}</text>`,
    );
    const body = wrapText(slide.text, 21, 6);
    const size = body.length <= 4 ? 70 : 60;
    parts.push(lines(body.length <= 4 ? body : wrapText(slide.text, 24, 7), 700, size * 1.22, size, 700));
  } else {
    parts.push(lines(wrapText(slide.line, 24, 5), 600, 74, 60, 700));
    parts.push(
      `<rect x="${x}" y="1010" rx="36" width="${SAFE_AREA.right - x}" height="150" fill="#ffffff"/>`,
      lines(wrapText(slide.cta, 30, 2).map((l) => l), 1070, 56, 44, 800).replace(/fill="#ffffff"/g, `fill="${color}"`),
    );
  }
  if (brand.footer) {
    parts.push(`<text x="${x}" y="${SAFE_AREA.bottom - 330}" font-size="34" font-weight="600" fill="#ffffff" fill-opacity="0.75">${xml(wrapText(brand.footer, 40, 1)[0] ?? "")}</text>`);
  }
  parts.push(`</svg>`);
  return parts.join("");
}

/**
 * The caption exactly as it goes to Instagram: the text, the outlets the news came from,
 * the call to action, a note that the voice is AI-made, then hashtags. Links are removed
 * (Instagram doesn't make them clickable).
 */
export function composeReelCaption(input: {
  body: string;
  outlets: readonly string[];
  cta: string;
  hashtags: readonly string[];
  aiVoice?: boolean;
}): string {
  const tags = cleanHashtags(input.hashtags, REEL_LIMITS.hashtags);
  const outlets = [...new Set(input.outlets.map((o) => o.trim()).filter((o) => o && o !== "manual"))].slice(0, 4);
  const parts = [stripUrls(input.body)];
  if (outlets.length) parts.push(`Sources: ${outlets.join(", ")}`);
  parts.push(stripUrls(input.cta));
  if (input.aiVoice ?? true) parts.push("Voice: AI-generated.");
  let text = parts.filter(Boolean).join("\n\n");
  if (tags.length) text += `\n\n${tags.map((t) => `#${t}`).join(" ")}`;
  return text;
}

export type CaptionProblem = { message: string };

/** Checks a caption before it can be approved or posted. Empty list = fine. */
export function checkReelCaption(caption: string, hashtags: readonly string[], bannedWords: readonly string[] = []): CaptionProblem[] {
  const problems: CaptionProblem[] = [];
  const text = caption.trim();
  if (text.length < 10) problems.push({ message: "Caption is too short" });
  if (text.length > REEL_LIMITS.caption) problems.push({ message: `Caption is over ${REEL_LIMITS.caption} characters` });
  const inline = (text.match(/#[A-Za-z0-9_]+/g) ?? []).length;
  if (inline > 30) problems.push({ message: "Instagram allows 30 hashtags at most" });
  if (hashtags.length > REEL_LIMITS.hashtags) problems.push({ message: `Use ${REEL_LIMITS.hashtags} hashtags at most` });
  if ((text.match(/(^|\s)@[A-Za-z0-9_.]+/g) ?? []).length > 20) problems.push({ message: "Instagram allows 20 @-mentions at most" });
  const lower = text.toLowerCase();
  const hit = bannedWords.map((w) => w.trim()).filter((w) => w && lower.includes(w.toLowerCase()));
  if (hit.length) problems.push({ message: `Uses words the brand avoids: ${hit.join(", ")}` });
  return problems;
}

/** "41.5" -> "0:42" for the admin list. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "";
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
