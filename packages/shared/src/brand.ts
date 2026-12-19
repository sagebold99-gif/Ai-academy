/**
 * Branding agents (track C): text rules and the branded image card shared by the
 * admin console (preview) and services/content (publishing). Pure functions only.
 */

export const BRAND_PLATFORMS = ["linkedin", "instagram"] as const;
export type BrandPlatform = (typeof BRAND_PLATFORMS)[number];

export const BRAND_POST_KINDS = ["fact", "news", "tip"] as const;
export type BrandPostKind = (typeof BRAND_POST_KINDS)[number];

export const BRAND_FACT_KINDS = ["course", "offer", "announcement", "achievement", "tip", "other"] as const;
export type BrandFactKind = (typeof BRAND_FACT_KINDS)[number];

/** Platform limits (LinkedIn commentary and Instagram caption), with our own caps on hashtags. */
export const LIMITS = {
  linkedin: { total: 3000, hashtags: 5 },
  instagram: { total: 2200, hashtags: 10, platformMaxHashtags: 30 },
  body: 2000,
  headline: 90,
  subline: 140,
} as const;

const HASHTAG = /^[A-Za-z0-9_]{1,60}$/;

/** Cleans a hashtag list: strips '#', drops invalid or duplicate tags (case-insensitive), caps the count. */
export function cleanHashtags(tags: readonly string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().replace(/^#+/, "");
    if (!HASHTAG.test(t) || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** Splits free text such as "#AI, upskilling  #LearnAI" into tags. */
export function parseHashtagInput(text: string): string[] {
  return text.split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean);
}

/**
 * LinkedIn "little text format": these characters are reserved in `commentary` and must be
 * backslash-escaped, or the post is rejected or rendered wrongly.
 * https://learn.microsoft.com/linkedin/marketing/community-management/shares/little-text-format
 */
const LITTLE_TEXT_RESERVED = /[|{}@[\]()<>#\\*_~]/g;
export const escapeLittleText = (text: string) => text.replace(LITTLE_TEXT_RESERVED, (c) => `\\${c}`);

/** Instagram doesn't link URLs in captions, so they are removed from the body. */
export const stripUrls = (text: string) =>
  text.replace(/https?:\/\/\S+/gi, "").replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").trim();

/** Hashtags that the body itself carries (the model is told not to, but some do). */
const stripInlineHashtagLines = (text: string) =>
  text
    .split("\n")
    .filter((line) => !/^\s*(#[A-Za-z0-9_]+\s*)+$/.test(line))
    .join("\n")
    .trim();

/** The exact text that gets published, as a reviewer should see it. */
export function composePost(platform: BrandPlatform, body: string, hashtags: readonly string[]): string {
  const tags = cleanHashtags(hashtags, LIMITS[platform].hashtags);
  const cleanBody = stripInlineHashtagLines(platform === "instagram" ? stripUrls(body) : body.trim());
  return tags.length ? `${cleanBody}\n\n${tags.map((t) => `#${t}`).join(" ")}` : cleanBody;
}

/** The commentary as LinkedIn's API wants it: body escaped, hashtags kept as hashtag elements. */
export function linkedinCommentary(body: string, hashtags: readonly string[]): string {
  const tags = cleanHashtags(hashtags, LIMITS.linkedin.hashtags);
  const text = escapeLittleText(stripInlineHashtagLines(body.trim()));
  return tags.length ? `${text}\n\n${tags.map((t) => `#${t}`).join(" ")}` : text;
}

export type PostProblem = { field: "body" | "hashtags" | "headline" | "subline"; message: string };

/** Checks a post against platform limits and the brand's banned words. Empty list = fine to publish. */
export function checkPost(
  platform: BrandPlatform,
  post: { body: string; hashtags: readonly string[]; headline?: string | null; subline?: string | null },
  bannedWords: readonly string[] = [],
): PostProblem[] {
  const problems: PostProblem[] = [];
  const body = post.body.trim();
  if (body.length < 10) problems.push({ field: "body", message: "Text is too short" });
  if (body.length > LIMITS.body) problems.push({ field: "body", message: `Text is over ${LIMITS.body} characters` });
  const total = composePost(platform, body, post.hashtags).length;
  if (total > LIMITS[platform].total) {
    problems.push({ field: "body", message: `Post is ${total} characters; ${platform} allows ${LIMITS[platform].total}` });
  }
  const bad = post.hashtags.filter((t) => !HASHTAG.test(t.replace(/^#+/, "")));
  if (bad.length) problems.push({ field: "hashtags", message: "Hashtags may only use letters, numbers and _" });
  if (post.hashtags.length > LIMITS[platform].hashtags) {
    problems.push({ field: "hashtags", message: `Up to ${LIMITS[platform].hashtags} hashtags` });
  }
  if ((post.headline ?? "").length > LIMITS.headline) problems.push({ field: "headline", message: `Headline is over ${LIMITS.headline} characters` });
  if ((post.subline ?? "").length > LIMITS.subline) problems.push({ field: "subline", message: `Second line is over ${LIMITS.subline} characters` });
  const haystack = `${body}\n${post.headline ?? ""}\n${post.subline ?? ""}`.toLowerCase();
  const hit = bannedWords.map((w) => w.trim()).filter((w) => w && haystack.includes(w.toLowerCase()));
  if (hit.length) problems.push({ field: "body", message: `Uses words the brand avoids: ${hit.join(", ")}` });
  return problems;
}

// ---------------------------------------------------------------------------
// Branded image card (SVG). The same SVG is previewed in the admin console and
// converted to JPEG by the worker for Instagram and LinkedIn.
// ---------------------------------------------------------------------------

export const CARD = { width: 1080, height: 1350 } as const; // 4:5 portrait, inside Instagram's allowed ratios

export type CardInput = {
  academyName: string;
  headline: string;
  subline?: string | null;
  label: string;
  footer?: string | null;
  color: string;
};

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Greedy word wrap by character count (fonts differ slightly; the counts leave room). */
export function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const word = w.length > maxChars ? `${w.slice(0, maxChars - 1)}…` : w;
    const next = line ? `${line} ${word}` : word;
    if (next.length <= maxChars) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1]!;
    lines[maxLines - 1] = last.length >= maxChars ? `${last.slice(0, maxChars - 1)}…` : `${last}…`;
  }
  return lines;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const FONT = "DejaVu Sans, Liberation Sans, Arial, Helvetica, sans-serif";

export function brandCardSvg(input: CardInput): string {
  const color = HEX.test(input.color) ? input.color : "#4F46E5";
  // About 0.62 em per bold character: 17 characters at 80 px and 21 at 66 px fit the 900 px text width.
  const big = wrapText(input.headline, 17, 4);
  const head = big.length <= 3 ? big : wrapText(input.headline, 21, 5);
  const headSize = big.length <= 3 ? 80 : 66;
  const sub = input.subline ? wrapText(input.subline, 34, 3) : [];
  const headLine = headSize * 1.15;
  const headTop = 420;
  const subTop = headTop + head.length * headLine + 40;
  const text = (lines: string[], y0: number, step: number, size: number, weight: number, opacity = 1) =>
    lines
      .map((l, i) => `<text x="90" y="${Math.round(y0 + i * step)}" font-size="${size}" font-weight="${weight}" fill="#ffffff" fill-opacity="${opacity}">${xml(l)}</text>`)
      .join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}" font-family="${FONT}">`,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="#0f172a"/></linearGradient></defs>`,
    `<rect width="100%" height="100%" fill="url(#g)"/>`,
    `<circle cx="960" cy="160" r="260" fill="#ffffff" fill-opacity="0.06"/>`,
    `<text x="90" y="150" font-size="44" font-weight="700" fill="#ffffff">${xml(wrapText(input.academyName, 30, 1)[0] ?? "")}</text>`,
    `<rect x="90" y="230" rx="28" width="${Math.max(200, input.label.length * 24 + 64)}" height="56" fill="#ffffff" fill-opacity="0.16"/>`,
    `<text x="122" y="269" font-size="30" font-weight="700" letter-spacing="3" fill="#ffffff">${xml(input.label.toUpperCase().slice(0, 24))}</text>`,
    text(head, headTop, headLine, headSize, 800),
    text(sub, subTop, 54, 42, 400, 0.88),
    `<rect x="90" y="1180" width="900" height="2" fill="#ffffff" fill-opacity="0.3"/>`,
    input.footer ? `<text x="90" y="1250" font-size="36" font-weight="600" fill="#ffffff">${xml(wrapText(input.footer, 44, 1)[0] ?? "")}</text>` : "",
    `</svg>`,
  ].join("");
}

export const CARD_LABEL: Record<BrandPostKind, string> = { fact: "AI Academy", news: "AI news", tip: "AI tip" };
export const FACT_LABEL: Record<BrandFactKind, string> = {
  course: "New course",
  offer: "Offer",
  announcement: "Announcement",
  achievement: "Milestone",
  tip: "AI tip",
  other: "AI Academy",
};

/** Footer line on the card: the site's host name, without https:// or a trailing slash. */
export function cardFooter(websiteUrl: string | null | undefined): string | null {
  if (!websiteUrl) return null;
  try {
    const u = new URL(websiteUrl);
    return (u.host + u.pathname).replace(/^www\./, "").replace(/\/$/, "");
  } catch {
    return null;
  }
}
