import { decodeEntities, plainText } from "../feeds.js";
import type { Paper } from "./plan.js";
import type { Topic } from "./topics.js";

/**
 * Where papers come from. Only metadata is stored (arXiv metadata is CC0); videos link to the arXiv abstract page and
 * never host the PDF. arXiv's API terms: at most one request every 3 seconds, one connection at a time, and no claim
 * that arXiv endorses us (https://info.arxiv.org/help/api/tou.html).
 */
export const ARXIV_API = "https://export.arxiv.org/api/query";
export const HF_DAILY = "https://huggingface.co/api/daily_papers";
export const USER_AGENT = "AI-Academy-ResearchBot/0.1";
export const ARXIV_GAP_MS = 3_100;

const tag = (block: string, name: string) => block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"))?.[1] ?? null;

/** arXiv id without version from an abs or pdf link, e.g. http://arxiv.org/abs/2612.02851v1 -> 2612.02851. */
export function arxivId(link: string): string | null {
  return link.match(/arxiv\.org\/(?:abs|pdf)\/([a-z.-]*\/?\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?/i)?.[1] ?? null;
}

export function arxivQueryUrl(topic: Topic, max = 40): string {
  const cats = topic.categories.map((c) => `cat:${c}`).join(" OR ");
  const kws = topic.keywords.map((k) => (k.includes(" ") ? `abs:"${k}"` : `abs:${k}`)).join(" OR ");
  const q = new URLSearchParams({
    search_query: `(${cats}) AND (${kws})`,
    sortBy: "submittedDate",
    sortOrder: "descending",
    max_results: String(max),
  });
  return `${ARXIV_API}?${q.toString()}`;
}

/** Parses the arXiv API's Atom answer. */
export function parseArxiv(xml: string, topic: string): Paper[] {
  const out: Paper[] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
    const b = m[1] ?? "";
    const id = arxivId(plainText(tag(b, "id") ?? ""));
    const title = plainText(tag(b, "title") ?? "");
    const abstract = plainText(tag(b, "summary") ?? "");
    const published = (tag(b, "published") ?? "").trim().slice(0, 10);
    if (!id || !title || !abstract || !/^\d{4}-\d{2}-\d{2}$/.test(published)) continue;
    const authors = [...b.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi)].map((a) => decodeEntities((a[1] ?? "").trim())).filter(Boolean);
    out.push({ id, title, abstract, published, authors, url: `https://arxiv.org/abs/${id}`, topic });
  }
  return out;
}

/** Upvotes per arXiv id from Hugging Face's Daily Papers list (a popularity signal; absent papers count 0). */
export function parseHfDaily(json: unknown): Map<string, number> {
  const votes = new Map<string, number>();
  if (!Array.isArray(json)) return votes;
  for (const item of json as Array<{ paper?: { id?: unknown; upvotes?: unknown } }>) {
    const id = typeof item.paper?.id === "string" ? item.paper.id : null;
    const up = Number(item.paper?.upvotes ?? 0);
    if (id && /^\d{4}\.\d{4,5}$/.test(id)) votes.set(id, Number.isFinite(up) ? up : 0);
  }
  return votes;
}

/**
 * Ranks candidates for one topic: keyword hits in the title count most, then Hugging Face upvotes, then freshness
 * (halved every 3 days). Papers older than `maxAgeDays` or already used are dropped.
 */
export function rankPapers(papers: Paper[], topic: Topic, votes: Map<string, number>, now: Date, opts: { maxAgeDays?: number; skip?: Set<string> } = {}): Paper[] {
  const maxAge = opts.maxAgeDays ?? 10;
  const hits = (s: string) => topic.keywords.filter((k) => s.toLowerCase().includes(k.toLowerCase())).length;
  const scored = papers
    .filter((p) => !opts.skip?.has(p.id))
    .map((p) => {
      const ageDays = (now.getTime() - Date.parse(`${p.published}T00:00:00Z`)) / 86_400_000;
      const up = votes.get(p.id) ?? 0;
      const score = 3 * hits(p.title) + hits(p.abstract) + 2 * Math.log2(1 + up) + 4 * Math.pow(0.5, ageDays / 3);
      return { p: { ...p, upvotes: up, score }, score, ageDays };
    })
    .filter((x) => x.ageDays <= maxAge && x.ageDays >= -1);
  scored.sort((a, b) => b.score - a.score);
  return scored.map((x) => x.p);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Recent papers per topic, best first. Network errors for one source don't stop the others. */
export async function findPapers(topics: Topic[], now: Date, opts: { fetchImpl?: typeof fetch; log?: (m: string) => void; skip?: Set<string>; maxAgeDays?: number } = {}): Promise<Map<string, Paper[]>> {
  const f = opts.fetchImpl ?? fetch;
  const headers = { "user-agent": USER_AGENT };
  const votes = new Map<string, number>();
  for (let d = 0; d < 7; d++) {
    const day = new Date(now.getTime() - d * 86_400_000).toISOString().slice(0, 10);
    try {
      const r = await f(`${HF_DAILY}?date=${day}&limit=100`, { headers, signal: AbortSignal.timeout(20_000) });
      if (r.ok) for (const [k, v] of parseHfDaily(await r.json())) votes.set(k, v);
    } catch (e) {
      opts.log?.(`hf daily papers ${day}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const out = new Map<string, Paper[]>();
  for (const [i, t] of topics.entries()) {
    if (i > 0) await sleep(ARXIV_GAP_MS);
    try {
      const r = await f(arxivQueryUrl(t), { headers, signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      out.set(t.id, rankPapers(parseArxiv(await r.text(), t.id), t, votes, now, { skip: opts.skip, maxAgeDays: opts.maxAgeDays }));
    } catch (e) {
      opts.log?.(`arXiv ${t.id}: ${e instanceof Error ? e.message : String(e)}`);
      out.set(t.id, []);
    }
  }
  return out;
}
