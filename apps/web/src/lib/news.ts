import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { PostgrestClient } from "@supabase/postgrest-js";
import { publicEnv } from "@/lib/env";
import type { Database, NewsFeedItem, SiteFeedItem } from "@/lib/database.types";

/**
 * The public AI news page (track C stage C4). Session-less (anon key), like the course catalog, so
 * every visitor gets the same cached list. public.news_feed returns only stories whose video already
 * went out publicly, and nothing while the page is switched off in the admin console.
 * Invalidate with updateTag(NEWS_TAG) when the page is switched on or off; new posts show within minutes.
 */
export const NEWS_TAG = "news";

function anon() {
  const key = publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return new PostgrestClient<Database>(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/rest/v1`, {
    headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) },
  });
}

export async function getNewsFeed(): Promise<NewsFeedItem[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(NEWS_TAG);
  const { data, error } = await anon().rpc("news_feed", { _limit: 30 });
  if (error) throw new Error(`news query failed: ${error.message}`);
  return (data ?? []) as NewsFeedItem[];
}

/**
 * Write-ups the superadmin approved for the site (standing work, docs/automation/agents-24x7.md): the day's AI news
 * and AI papers explained. Nothing reaches this list without that approval on the desk.
 */
export async function getSiteFeed(kind: "news" | "paper"): Promise<SiteFeedItem[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(NEWS_TAG);
  const { data, error } = await anon().rpc("site_feed", { _kind: kind, _limit: 30 });
  if (error) throw new Error(`site feed query failed: ${error.message}`);
  return (data ?? []) as SiteFeedItem[];
}

/** Only YouTube's own id format becomes a link. */
export const youtubeShortUrl = (id: string | null) =>
  id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? `https://www.youtube.com/shorts/${id}` : null;

/** Courses link with tracking tags, so visits from the news page show up in analytics. */
export const COURSES_FROM_NEWS = "/courses?utm_source=ai-news&utm_medium=site&utm_campaign=ai-news";
