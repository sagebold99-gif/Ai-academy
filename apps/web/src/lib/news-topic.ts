/**
 * Picks the topic of a news story from its own words, for the cover picture and the label on its card (/news).
 * Pure and client-safe. The pictures are drawn by the site (components/news/news-cover.tsx): no image is copied
 * or loaded from the story's source.
 */
export type NewsTopic = "safety" | "agents" | "hardware" | "creative" | "business" | "tools" | "research" | "models" | "general";

export const NEWS_TOPIC_LABEL: Record<NewsTopic, string> = {
  safety: "Safety",
  agents: "Agents",
  hardware: "Chips and compute",
  creative: "Creative AI",
  business: "Business and policy",
  tools: "Developer tools",
  research: "Research",
  models: "Models",
  general: "AI news",
};

// Order matters only on a tie: the earlier topic wins.
const RULES: readonly (readonly [NewsTopic, RegExp])[] = [
  ["safety", /\b(safety|safe|unsafe|alignment|guardrails?|jailbreak\w*|risks?|harm\w*|ethic\w*|bias(ed|es)?|misuse|security|vulnerab\w*|attacks?|paranoia|evil|deepfakes?)\b/g],
  ["agents", /\b(agents?|agentic|multi-agent|mcp|sandbox\w*|orchestrat\w*)\b/g],
  ["hardware", /\b(gpus?|chips?|nvidia|amd|tsmc|data ?cent(er|re)s?|datacent(er|re)s?|semiconductors?|hardware|on-device|compute)\b/g],
  ["creative", /\b(music|images?|videos?|animat\w*|art|artists?|audio|voices?|creative|films?|melod\w*)\b/g],
  ["business", /\b(funding|raises?|raised|acquir\w*|ipo|revenue|valuation|regulat\w*|laws?|policy|policies|government|courts?|lawsuits?|copyright|ban|bans|banned|billion|million)\b/g],
  ["tools", /\b(code|coding|codex|developers?|open[- ]source|github|sdk|apis?|frameworks?|librar(y|ies)|compilers?|runtimes?)\b/g],
  ["research", /\b(papers?|arxiv|stud(y|ies)|research\w*|benchmarks?|experiments?)\b/g],
  ["models", /\b(models?|llms?|gpt\S*|claude|gemini|llama|mistral|weights|fine-tun\w*|tokens?)\b/g],
];

// Feeds use typographic hyphens ("data‑center"); the rules are written with plain ones.
const plain = (s: string) => s.toLowerCase().replace(/[\u2010-\u2015]/g, "-").replace(/-(?=cent(er|re))/g, " ");
const hits = (re: RegExp, s: string) => s.match(re)?.length ?? 0;

/** The topic whose words appear most; a word in the headline counts three times one in the summary. */
export function newsTopic(headline: string, summary = ""): NewsTopic {
  const h = plain(headline);
  const s = plain(summary);
  let best: NewsTopic = "general";
  let top = 0;
  for (const [topic, re] of RULES) {
    const score = hits(re, h) * 3 + hits(re, s);
    if (score > top) {
      top = score;
      best = topic;
    }
  }
  return best;
}

/** A stable number from a story's id (FNV-1a), so its cover looks the same on every visit and differs from its neighbours. */
export function newsSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Small repeatable random-number source (mulberry32): the same seed always gives the same picture. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The site's name for a link, without "www.". */
export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The counter beside the swipe buttons: "3 of 11" on a phone (one card in view), "1 to 3 of 11" on wider screens. */
export function swipePositionText({ first, shown, total }: { first: number; shown: number; total: number }): string {
  if (total === 0) return "";
  const last = Math.min(first + shown, total);
  return shown <= 1 || last === first + 1 ? `${first + 1} of ${total}` : `${first + 1} to ${last} of ${total}`;
}
