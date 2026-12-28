import { safeFetch } from "@academy/shared/safe-fetch";
import { pageText } from "./agents/resources.js";
import type { StoryInput } from "./llm.js";

/**
 * The articles behind a news story, read before the writer writes. Many feeds give only a headline, and a summary written
 * from a headline fills the gaps with guesses. What an article says is data for the model, as the feed's words are. An
 * article that doesn't open changes nothing: the story is then written from the feed, as before.
 */
const ENOUGH = 400;
const MAX_ARTICLES = 2;
export const ARTICLE_CHARS = 3000;
type Fetch = typeof safeFetch;

export async function readArticle(url: string, open: Fetch = safeFetch): Promise<string | null> {
  try {
    const res = await open(url, { timeoutMs: 10_000, maxBytes: 4_000_000, headers: { "user-agent": "ai-academy-news/1.0", accept: "text/html" } });
    if (res.status !== 200 || !(res.headers.get("content-type") ?? "").includes("text/html")) return null;
    const text = pageText(await res.text(), ARTICLE_CHARS);
    // Less than this is a sign-in wall or a page drawn by scripts.
    return text.length >= 300 ? text : null;
  } catch {
    return null;
  }
}

/** The story with the start of up to two articles, for the items whose feed says little. */
export async function withArticles<S extends StoryInput>(story: S, read: (url: string) => Promise<string | null> = readArticle): Promise<S> {
  const thin = story.items.slice(0, 8).map((item, i) => ({ item, i })).filter(({ item }) => (item.excerpt?.length ?? 0) < ENOUGH).slice(0, MAX_ARTICLES);
  const texts = new Map(await Promise.all(thin.map(async ({ item, i }) => [i, await read(item.url)] as const)));
  return { ...story, items: story.items.map((item, i) => (texts.get(i) ? { ...item, article: texts.get(i)! } : item)) };
}
