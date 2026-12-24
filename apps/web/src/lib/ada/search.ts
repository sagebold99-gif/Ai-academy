import { HELP_ARTICLES, type HelpArticle } from "./knowledge";
import type { AdaAudience } from "./types";

// Keyword search over Ada's help articles (BM25 over title, keywords and body). It runs in memory in well under a
// millisecond, makes no model call and needs no settings, so it also serves signed-out visitors and keeps working
// when the hub is out of calls. Pure: tested in tests/ada-search.test.ts.

const STOP = new Set(
  ("a an and are as at be but by can do does for from how i if in is it its me my of on or so that the this to was " +
    "we what when where which who why will with you your our us i'm im it's dont don't cant can't please hi hello hey " +
    "ada want need get got have has").split(" "),
);

/** Lower-case words, stop words dropped, simple plural and -ing endings trimmed. */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}:\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** The articles an audience may read. Visitors see only public ones; each role adds its own. */
export function visibleTo(audience: AdaAudience, a: Pick<HelpArticle, "audience">): boolean {
  if (a.audience === "all") return true;
  if (audience === "admin") return true;
  if (audience === "instructor") return a.audience === "instructor" || a.audience === "learner";
  if (audience === "learner") return a.audience === "learner";
  return false;
}

type Doc = { article: HelpArticle; tf: Map<string, number>; len: number };

function index(articles: readonly HelpArticle[]): { docs: Doc[]; df: Map<string, number>; avg: number } {
  const docs = articles.map((article) => {
    // Title and keywords count twice: they name the subject.
    const words = [...tokens(article.title), ...tokens(article.title), ...tokens(article.keywords), ...tokens(article.keywords), ...tokens(article.body)];
    const tf = new Map<string, number>();
    for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
    return { article, tf, len: words.length };
  });
  const df = new Map<string, number>();
  for (const d of docs) for (const w of d.tf.keys()) df.set(w, (df.get(w) ?? 0) + 1);
  const avg = docs.reduce((s, d) => s + d.len, 0) / Math.max(1, docs.length);
  return { docs, df, avg };
}

const INDEX = index(HELP_ARTICLES);

/**
 * The best `limit` articles for `query` that `audience` may read, best first. Articles with no matching word are
 * left out, so an empty list means nothing fits.
 */
export function searchHelp(query: string, audience: AdaAudience, limit = 3, idx = INDEX): HelpArticle[] {
  const q = [...new Set(tokens(query))];
  if (q.length === 0) return [];
  const n = idx.docs.length;
  const k1 = 1.2;
  const b = 0.75;
  return idx.docs
    .filter((d) => visibleTo(audience, d.article))
    .map((d) => {
      let score = 0;
      for (const w of q) {
        const f = d.tf.get(w);
        if (!f) continue;
        const df = idx.df.get(w) ?? 0;
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / idx.avg)));
      }
      return { a: d.article, score };
    })
    .filter((r) => r.score > 0)
    .sort((x, y) => y.score - x.score)
    // Weak matches next to a strong one are noise: keep only those at least a third as good as the best.
    .filter((r, _i, all) => r.score >= all[0].score / 3)
    .slice(0, limit)
    .map((r) => r.a);
}

/** For tests and new article sets. */
export const buildIndex = index;
