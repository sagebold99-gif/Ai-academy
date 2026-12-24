import { wrapText } from "@academy/shared/brand";
import { cardSvgFor, renderJpeg, type ImageHost } from "../../brand/image.js";
import type { Handler } from "../runtime.js";
import { designCardInput, type DesignCardInput } from "./contracts.js";

/**
 * Designer (marketing), no model: for each social post waiting for review that gets an image card, it checks the
 * card (does the text fit the template, banned words, colour contrast) and draws a preview with the same template the
 * Publisher posts (cardSvgFor + renderJpeg), uploaded to previews/<post id>.jpg in the private image bucket. The
 * preview and the findings are saved on the post when the task finishes (ops.done_design_card); nothing leaves the
 * academy. Without an image host the checks still run and the post says that no image was uploaded.
 */

/** The card's text is white (packages/shared brandCardSvg); the brand colour is the background at the top. */
export const CARD_TEXT = "#ffffff";
/** WCAG AA for large text: every line on the card is 30 px or bigger on a 1080 px card. */
export const MIN_CONTRAST = 3;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio of two #rrggbb colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The headline the card shows: the post's card headline, or its first line. */
export const cardHeadline = (t: Pick<DesignCardInput, "image_headline" | "body">) =>
  t.image_headline || t.body.split("\n")[0]!.slice(0, 80);

const cut = (lines: string[]) => lines.some((l) => l.endsWith("…"));

/** The Designer's checks, always in the same order. Empty = the card is fine. */
export function designChecks(t: DesignCardInput): string[] {
  const findings: string[] = [];
  const headline = cardHeadline(t);
  // Same wrapping as brandCardSvg: 17 characters a line in 3 lines at 80 px, else 21 in 5 at 66 px.
  const big = wrapText(headline, 17, 4);
  const head = big.length <= 3 ? big : wrapText(headline, 21, 5);
  if (!t.image_headline) findings.push("The post has no card headline, so the card uses its first line. Add a short headline.");
  if (cut(head)) findings.push(`The headline is cut off on the card (${headline.length} characters). Use shorter words or a shorter headline.`);
  if (t.image_subline && cut(wrapText(t.image_subline, 34, 3))) {
    findings.push(`The second line is cut off on the card (${t.image_subline.length} characters). Keep it under about 90.`);
  }
  const text = `${headline}\n${t.image_subline ?? ""}`.toLowerCase();
  const banned = t.profile.banned_words.map((w) => w.trim()).filter((w) => w && text.includes(w.toLowerCase()));
  if (banned.length) findings.push(`The card uses words the brand avoids: ${banned.join(", ")}.`);
  const ratio = contrastRatio(t.profile.brand_color, CARD_TEXT);
  if (ratio < MIN_CONTRAST) {
    findings.push(`White text on the brand colour ${t.profile.brand_color} has a contrast of ${ratio.toFixed(1)}:1; the card needs at least ${MIN_CONTRAST}:1. Pick a darker brand colour.`);
  }
  if (!t.profile.website_url) findings.push("The card has no web address at the bottom. Add the site in Brand and schedule.");
  return findings;
}

export const previewPath = (postId: string) => `previews/${postId}.jpg`;

export function designerHandler(images: ImageHost | null): Handler {
  return async (task) => {
    const t = designCardInput.parse(task.input);
    const findings = designChecks(t);
    const card = {
      kind: t.kind, fact_kind: t.fact_kind ?? null, image_headline: t.image_headline ?? null,
      image_subline: t.image_subline ?? null, body: t.body,
    };
    const jpeg = await renderJpeg(cardSvgFor(card, {
      academy_name: t.profile.academy_name, brand_color: t.profile.brand_color, website_url: t.profile.website_url ?? null,
    }));
    let path: string | null = null;
    let url: string | null = null;
    if (images) {
      path = previewPath(t.post_id);
      url = await images.put(path, jpeg);
    }
    return {
      output: {
        post_id: t.post_id, uploaded: Boolean(images), preview_path: path, preview_url: url, findings,
        bytes: jpeg.length, contrast: Number(contrastRatio(t.profile.brand_color, CARD_TEXT).toFixed(2)),
        ...(images ? {} : { note: "No image host is set (SUPABASE_URL and SUPABASE_SECRET_KEY): the checks ran, no preview was uploaded." }),
      },
    };
  };
}
