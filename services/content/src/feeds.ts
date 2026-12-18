/** Minimal, dependency-free readers for RSS 2.0, RSS 1.0 (RDF), Atom and the Hacker News Algolia API. */

export type FeedEntry = { url: string; title: string; excerpt: string | null; publishedAt: Date | null };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/** Text content of an XML/HTML fragment: CDATA unwrapped, tags removed, entities decoded, whitespace collapsed. */
export function plainText(fragment: string): string {
  let s = fragment.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  s = decodeEntities(s); // escaped HTML inside RSS descriptions becomes tags here …
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " "); // … and is stripped here
  return decodeEntities(s).replace(/\s+/g, " ").trim();
}

function tag(block: string, names: string[]): string | null {
  for (const n of names) {
    const m = block.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, "i"));
    if (m?.[1] !== undefined) return m[1];
  }
  return null;
}

function atomLink(block: string): string | null {
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => m[1] ?? "");
  const attr = (a: string, n: string) => a.match(new RegExp(`\\b${n}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] ?? null;
  const alt = links.find((a) => attr(a, "href") && (!attr(a, "rel") || attr(a, "rel") === "alternate"));
  return alt ? decodeEntities(attr(alt, "href")!) : null;
}

function toDate(s: string | null): Date | null {
  if (!s) return null;
  const d = new Date(plainText(s));
  return Number.isNaN(d.getTime()) ? null : d;
}

function clip(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}

export function parseFeed(xml: string, limit = 30): FeedEntry[] {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map((m) => m[2] ?? "");
  const out: FeedEntry[] = [];
  for (const b of blocks) {
    const title = plainText(tag(b, ["title"]) ?? "");
    const rawLink = tag(b, ["link"]);
    const url = (rawLink && plainText(rawLink)) || atomLink(b) || plainText(tag(b, ["guid", "id"]) ?? "");
    if (title.length < 3 || !/^https?:\/\//i.test(url)) continue;
    const body = tag(b, ["description", "summary", "content:encoded", "content"]);
    const excerpt = body ? clip(plainText(body), 600) : null;
    const publishedAt = toDate(tag(b, ["pubDate", "published", "dc:date", "updated"]));
    out.push({ url, title: clip(title, 300), excerpt: excerpt || null, publishedAt });
    if (out.length >= limit) break;
  }
  return out;
}

type HnHit = { title?: string | null; url?: string | null; objectID?: string; created_at?: string; points?: number };

/** Hacker News Algolia search JSON. Only stories that link out and look like AI news are kept. */
export function parseHn(json: unknown, limit = 30): FeedEntry[] {
  const hits = (json as { hits?: HnHit[] } | null)?.hits ?? [];
  const ai = /\b(ai|a\.i\.|llm|llms|gpt|openai|anthropic|claude|gemini|deepmind|llama|mistral|machine learning|neural|transformer|diffusion|agi|chatbot|nvidia|hugging ?face)\b/i;
  const out: FeedEntry[] = [];
  for (const h of hits) {
    const title = (h.title ?? "").trim();
    if (!h.url || !/^https?:\/\//i.test(h.url) || title.length < 3 || !ai.test(title)) continue;
    out.push({ url: h.url, title: clip(title, 300), excerpt: null, publishedAt: toDate(h.created_at ?? null) });
    if (out.length >= limit) break;
  }
  return out;
}
