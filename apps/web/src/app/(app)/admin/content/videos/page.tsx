import type { Metadata } from "next";
import Link from "next/link";
import { formatDuration } from "@academy/shared/video";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { ContentVideo, VideoInsights, VideoMetric, VideoSettingsView, VideoStatus, YoutubeInfo, YoutubeStatus } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { signedVideoLink } from "@/lib/supabase/video-links";
import { cn, formatDateTime } from "@/lib/utils";
import { VIDEO_VIEWS, videoViewSchema, type VideoView } from "@/lib/validation/video";
import {
  DecideVideoButtons,
  EditCaptionForm,
  EditYoutubeForm,
  NewsSettingsForm,
  ReelsTrialForm,
  RetryYoutubeButton,
  VideoSettingsForm,
  YoutubeSettingsForm,
} from "./forms";

export const metadata: Metadata = { title: "Videos" };

const VIEW_LABEL: Record<VideoView, string> = {
  review: "To review", making: "Being made", scheduled: "Approved", published: "Posted", closed: "Rejected or failed",
};
const VIEW_STATUSES: Record<VideoView, VideoStatus[]> = {
  review: ["review"], making: ["queued", "rendering"], scheduled: ["approved", "publishing"], published: ["published"], closed: ["rejected", "failed"],
};
const STATUS_LABEL: Record<VideoStatus, string> = {
  queued: "Waiting to be made", rendering: "Being made", review: "Waiting for you", approved: "Approved", publishing: "Posting now",
  published: "Posted", rejected: "Rejected", failed: "Failed",
};

const YT_LABEL: Record<YoutubeStatus, string> = {
  pending: "YouTube: trying again soon", uploading: "YouTube: uploading", posted: "On YouTube", failed: "YouTube failed",
};
/** Only YouTube's own id format becomes a link. */
const youtubeHref = (id: string | null) => (id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? `https://www.youtube.com/shorts/${id}` : undefined);

const num = new Intl.NumberFormat("en-IN");
const fmt = (n: number | null | undefined) => (n == null ? "–" : num.format(n));
const NETWORK: Record<VideoMetric["platform"], string> = { instagram: "Instagram", youtube: "YouTube" };

/** One line of numbers per network under a posted video. */
function MetricLine({ m }: { m: VideoMetric }) {
  if (m.views == null && m.reach == null && m.likes == null) {
    return m.last_error ? <p className="text-xs text-destructive">{NETWORK[m.platform]} numbers: {m.last_error}</p> : null;
  }
  const parts = [
    `${fmt(m.views)} views`,
    m.reach != null ? `${fmt(m.reach)} reached` : null,
    m.likes != null ? `${fmt(m.likes)} likes` : null,
    m.comments != null ? `${fmt(m.comments)} comments` : null,
    m.saves != null ? `${fmt(m.saves)} saves` : null,
    m.shares != null ? `${fmt(m.shares)} shares` : null,
    m.avg_watch_ms != null ? `${(m.avg_watch_ms / 1000).toFixed(1)} s average watch` : null,
  ].filter(Boolean);
  return (
    <p className="text-xs text-muted-foreground">
      <span className="font-medium text-foreground">{NETWORK[m.platform]}:</span> {parts.join(" · ")}
      {" "}(as of {formatDateTime(m.measured_at)})
    </p>
  );
}

const hostOf = (u: string) => {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
};
const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined);

export default async function VideosPage({ searchParams }: PageProps<"/admin/content/videos">) {
  await requireRole(["admin"], "/admin/content/videos");
  const { view } = videoViewSchema.parse(await searchParams);
  const supabase = await createClient();
  const [videos, settings, brand, insightsRes] = await Promise.all([
    supabase.rpc("content_admin_videos", { _view: view, _limit: 50 }),
    supabase.rpc("content_admin_video_settings"),
    supabase.rpc("content_admin_brand_settings"),
    supabase.rpc("content_admin_video_insights", { _days: 30 }),
  ]);
  const insights = (insightsRes.data ?? null) as VideoInsights | null;
  if (videos.error || settings.error) throw new Error("Failed to load videos");
  const list = (videos.data ?? []) as ContentVideo[];
  const s = settings.data as VideoSettingsView;
  const bannedWords = brand.data?.profile.banned_words ?? [];
  const count = (v: VideoView) => VIEW_STATUSES[v].reduce((n, st) => n + (s.counts?.[st] ?? 0), 0);
  const withFiles = view === "review" || view === "scheduled" || view === "closed" || view === "published";
  const links = new Map<string, { video: string | null; cover: string | null }>();
  if (withFiles) {
    await Promise.all(list.map(async (v) => {
      links.set(v.id, { video: await signedVideoLink(v.video_path), cover: await signedVideoLink(v.cover_path) });
    }));
  }
  const yt = new Map<string, YoutubeInfo>();
  const metrics = new Map<string, VideoMetric[]>();
  if (list.length > 0) {
    const ids = list.map((v) => v.id);
    const [r, m] = await Promise.all([
      supabase.rpc("content_admin_youtube_list", { _ids: ids }),
      supabase.rpc("content_admin_video_metrics", { _ids: ids }),
    ]);
    for (const row of (r.data ?? []) as YoutubeInfo[]) yt.set(row.video_id, row);
    for (const row of (m.data ?? []) as VideoMetric[]) metrics.set(row.video_id, [...(metrics.get(row.video_id) ?? []), row]);
  }
  const hours = insights?.by_hour ?? [];
  const bestHour = hours.length > 1 ? [...hours].sort((a, b) => b.avg_views - a.avg_views)[0] : null;
  const nextSlot = formatDateTime(s.next_slot);
  const slots = s.settings.slots.map((t) => t.slice(0, 5)).join(" and ");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/admin/content" className="text-sm text-muted-foreground hover:underline">← Content</Link>
          <h1 className="text-2xl font-semibold tracking-tight">Videos</h1>
          <p className="text-sm text-muted-foreground">
            Picked stories become 30 to 50 second vertical videos with an AI voice, word captions and branded cards.
            Nothing goes out until you approve it; approved videos post at {slots} IST, to Instagram and YouTube
            (whichever is on).
          </p>
        </div>
      </div>

      <div className="rounded-md border p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">Instagram Reels</span>
          <Badge variant={s.settings.instagram_enabled ? "default" : "outline"}>{s.settings.instagram_enabled ? "On" : "Off"}</Badge>
          <span className="text-muted-foreground">
            Automatic videos {s.settings.auto_render ? `on, up to ${s.settings.per_day} a day` : "off"}
            {s.settings.last_published_at ? `. Last Reel ${formatDateTime(s.settings.last_published_at)}` : ""}
          </span>
        </div>
        {s.settings.last_error && <p className="text-destructive">{s.settings.last_error}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="font-medium">YouTube Shorts</span>
          <Badge variant={s.settings.youtube_enabled ? "default" : "outline"}>{s.settings.youtube_enabled ? "On" : "Off"}</Badge>
          {s.settings.youtube_last_posted_at && (
            <span className="text-muted-foreground">Last Short {formatDateTime(s.settings.youtube_last_posted_at)}</span>
          )}
        </div>
        {s.settings.youtube_last_error && <p className="text-destructive">{s.settings.youtube_last_error}</p>}
      </div>

      {insights && Object.keys(insights.totals).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Last {insights.days} days</CardTitle>
            <CardDescription>Numbers are read once a day; Instagram&apos;s can lag by up to 2 days.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              {(["instagram", "youtube"] as const).map((p) => {
                const t = insights.totals[p];
                if (!t) return null;
                return (
                  <div key={p} className="rounded-md border p-3">
                    <p className="font-medium">{NETWORK[p]}</p>
                    <p className="text-muted-foreground">
                      {fmt(t.videos)} videos · {fmt(t.views)} views{p === "instagram" ? ` · ${fmt(t.reach)} reached · ${fmt(t.saves)} saves` : ""}
                      {" "}· {fmt(t.likes)} likes
                    </p>
                  </div>
                );
              })}
            </div>
            {hours.length > 0 && (
              <p className="text-muted-foreground">
                Average views by posting time (IST):{" "}
                {hours.map((h) => `${String(h.hour).padStart(2, "0")}:00 ${fmt(h.avg_views)} (${h.videos})`).join(", ")}.
                {bestHour && ` ${String(bestHour.hour).padStart(2, "0")}:00 does best so far; change the posting times in the video settings if it holds.`}
              </p>
            )}
            {insights.top.length > 0 && (
              <ol className="list-decimal pl-5 text-muted-foreground">
                {insights.top.map((t) => <li key={t.video_id}>{t.headline}: {fmt(t.views)} views</li>)}
              </ol>
            )}
          </CardContent>
        </Card>
      )}

      <nav className="flex flex-wrap gap-2" aria-label="Video status">
        {VIDEO_VIEWS.map((v) => (
          <Link key={v} href={`/admin/content/videos?view=${v}`} aria-current={v === view ? "page" : undefined}
            className={cn(buttonVariants({ variant: v === view ? "default" : "outline", size: "sm" }))}>
            {VIEW_LABEL[v]} ({count(v)})
          </Link>
        ))}
      </nav>

      {list.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {view === "review"
            ? "Nothing to review. Press Make video on a picked story, or turn on automatic videos below."
            : "Nothing here."}
        </p>
      )}

      <div className="grid gap-4">
        {list.map((v) => {
          const link = links.get(v.id);
          const editable = ["review", "approved", "rejected", "failed"].includes(v.status) && v.caption !== null;
          const y = yt.get(v.id);
          const ytLocked = y?.youtube_status === "uploading" || y?.youtube_status === "posted";
          const ytEditable = !!y && !ytLocked && ["review", "approved", "publishing", "published", "failed"].includes(v.status);
          return (
            <Card key={v.id}>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
                <div className="grid gap-1">
                  <CardTitle className="text-base">{v.headline ?? v.story_title}</CardTitle>
                  <CardDescription className="flex flex-wrap items-center gap-2">
                    <Badge variant={v.status === "failed" ? "destructive" : v.status === "published" ? "default" : "secondary"}>
                      {STATUS_LABEL[v.status]}
                    </Badge>
                    {v.duration_s !== null && <span>{formatDuration(Number(v.duration_s))}</span>}
                    {v.scheduled_for && <span>Posts {formatDateTime(v.scheduled_for)}</span>}
                    {v.published_at && <span>Posted {formatDateTime(v.published_at)}</span>}
                    {y?.youtube_status && (
                      <Badge variant={y.youtube_status === "failed" ? "destructive" : y.youtube_status === "posted" ? "default" : "secondary"}>
                        {YT_LABEL[y.youtube_status]}
                      </Badge>
                    )}
                  </CardDescription>
                </div>
                <DecideVideoButtons video={v} nextSlot={nextSlot} />
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-[240px_1fr]">
                {link?.video ? (
                  <video
                    controls preload="none" playsInline width={240} height={427}
                    poster={link.cover ?? undefined} className="rounded-md border bg-black"
                    aria-label={`Video: ${v.headline ?? v.story_title}`}
                  >
                    <source src={link.video} type="video/mp4" />
                  </video>
                ) : (
                  <div className="flex h-[427px] w-[240px] items-center justify-center rounded-md border p-4 text-center text-xs text-muted-foreground">
                    {v.status === "queued" || v.status === "rendering"
                      ? "Being made"
                      : v.video_path
                        ? "Preview needs SUPABASE_SECRET_KEY in the web app's settings"
                        : "No file"}
                  </div>
                )}
                <div className="grid content-start gap-3 text-sm">
                  <p className="text-muted-foreground">Story: {v.story_title}</p>
                  {v.points.length > 0 && (
                    <ol className="list-decimal pl-5">
                      {v.points.map((p) => <li key={p}>{p}</li>)}
                    </ol>
                  )}
                  {v.narration && (
                    <details>
                      <summary className="cursor-pointer text-muted-foreground">What the voice says</summary>
                      <p className="mt-2 whitespace-pre-line">{v.narration}</p>
                    </details>
                  )}
                  {editable ? <EditCaptionForm video={v} bannedWords={bannedWords} /> : v.caption && <p className="whitespace-pre-line">{v.caption}</p>}
                  {v.admin_note && <p className="text-muted-foreground">Your note: {v.admin_note}</p>}
                  {v.last_error && <p className="text-destructive">{v.last_error}</p>}
                  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {v.source_urls.map((u) => (
                      <li key={u}>
                        {safeHref(u) ? (
                          <a href={safeHref(u)} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">{hostOf(u)}</a>
                        ) : hostOf(u)}
                      </li>
                    ))}
                  </ul>
                  {ytEditable && y ? (
                    <details>
                      <summary className="cursor-pointer text-muted-foreground">YouTube title and description</summary>
                      <div className="mt-2"><EditYoutubeForm videoId={v.id} yt={y} bannedWords={bannedWords} /></div>
                    </details>
                  ) : y?.youtube_title ? <p className="text-muted-foreground">YouTube: {y.youtube_title}</p> : null}
                  {y?.youtube_error && <p className="text-destructive">YouTube: {y.youtube_error}</p>}
                  {(metrics.get(v.id) ?? []).map((m) => <MetricLine key={m.platform} m={m} />)}
                  {y?.youtube_status === "failed" && <RetryYoutubeButton videoId={v.id} />}
                  <div className="flex flex-wrap gap-4">
                    {v.permalink && (
                      <a href={v.permalink} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Open on Instagram</a>
                    )}
                    {youtubeHref(y?.youtube_id ?? null) && (
                      <a href={youtubeHref(y?.youtube_id ?? null)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Open on YouTube</a>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Video settings</CardTitle>
          <CardDescription>Brand colour, academy name and words to avoid come from Social posts → Brand and schedule.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <VideoSettingsForm settings={s.settings} />
          <ReelsTrialForm mode={s.settings.reels_trial ?? null} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">YouTube settings</CardTitle>
          <CardDescription>
            The same approved videos go up as Shorts. Each video&apos;s YouTube title and description can be edited above
            until its upload starts.
          </CardDescription>
        </CardHeader>
        <CardContent><YoutubeSettingsForm settings={s.settings} /></CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">AI news page</CardTitle>
          <CardDescription>
            A public page at <Link href="/news" className="underline underline-offset-2">/news</Link> with each posted story,
            its sources and video links, and a link to the courses. Good as the link in your Instagram bio.
          </CardDescription>
        </CardHeader>
        <CardContent><NewsSettingsForm enabled={s.settings.news_page_enabled ?? false} /></CardContent>
      </Card>
    </>
  );
}
