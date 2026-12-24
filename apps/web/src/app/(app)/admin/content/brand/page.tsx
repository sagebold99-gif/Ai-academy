import type { Metadata } from "next";
import Link from "next/link";
import { brandCardSvg, CARD_LABEL, cardFooter, composePost, FACT_LABEL } from "@academy/shared/brand";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import { marketingRpc, signedPreviewLink, type BrandPreview } from "@/lib/marketing";
import type { BrandChannel, BrandPost, BrandPostStatus, BrandSettings } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { cn, formatDateTime } from "@/lib/utils";
import { BRAND_VIEWS, brandViewSchema, type BrandView } from "@/lib/validation/brand";
import { DecideButtons, EditPostForm } from "./post-forms";

export const metadata: Metadata = { title: "Social posts" };

const VIEW_LABEL: Record<BrandView, string> = { review: "To review", scheduled: "Approved", published: "Published", closed: "Rejected or failed" };
const VIEW_STATUSES: Record<BrandView, BrandPostStatus[]> = {
  review: ["review", "redraft"], scheduled: ["approved", "publishing"], published: ["published"], closed: ["rejected", "failed"],
};
const STATUS_LABEL: Record<BrandPostStatus, string> = {
  review: "Waiting for you", redraft: "Being rewritten", approved: "Approved", publishing: "Posting now",
  published: "Published", rejected: "Rejected", failed: "Failed",
};
const NETWORK = { linkedin: "LinkedIn", instagram: "Instagram" } as const;
const DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const schedule = (c: BrandChannel) => `${c.post_days.map((d) => DAY[d]).join(", ")} at ${c.post_time.slice(0, 5)} IST`;
const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export default async function BrandPostsPage({ searchParams }: PageProps<"/admin/content/brand">) {
  await requireRole(["admin"], "/admin/content/brand");
  const { view } = brandViewSchema.parse(await searchParams);
  const supabase = await createClient();
  const [posts, settings, designed] = await Promise.all([
    supabase.rpc("content_admin_brand_posts", { _view: view, _limit: 100 }),
    supabase.rpc("content_admin_brand_settings"),
    // The Designer's previews (agent team R4). Before that migration is applied the call fails: show none.
    marketingRpc(supabase, "content_admin_brand_previews", {}),
  ]);
  if (posts.error || settings.error) throw new Error("Failed to load posts");
  const list = (posts.data ?? []) as BrandPost[];
  const shown = (designed.error ? [] : (designed.data ?? [])).filter((d) => list.some((p) => p.id === d.post_id));
  const previews = new Map(await Promise.all(shown.map(async (d) =>
    [d.post_id, { ...d, link: await signedPreviewLink(d.preview_path) }] as const)));
  const s = settings.data as BrandSettings;
  const count = (v: BrandView) => VIEW_STATUSES[v].reduce((n, st) => n + (s.counts?.[st] ?? 0), 0);
  const withImage = Object.fromEntries(s.channels.map((c) => [c.platform, c.with_image]));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/admin/content" className="text-sm text-muted-foreground hover:underline">← Content</Link>
          <h1 className="text-2xl font-semibold tracking-tight">Social posts</h1>
          <p className="text-sm text-muted-foreground">
            The LinkedIn and Instagram agents write posts about the academy for each slot in your schedule.
            {s.profile.auto_approve ? " Auto-approve is on, so drafts go out without review." : " Nothing goes out until you approve it."}
          </p>
        </div>
        <Link href="/admin/content/brand/settings" className={buttonVariants({ variant: "outline", size: "sm" })}>Brand and schedule</Link>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {s.channels.map((c) => (
          <div key={c.platform} className="rounded-md border p-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-medium">{NETWORK[c.platform]}</span>
              <Badge variant={c.enabled ? "default" : "outline"}>{c.enabled ? "On" : "Off"}</Badge>
              {c.account_label && <span className="text-muted-foreground">{c.account_label}</span>}
            </div>
            <p className="text-muted-foreground">{schedule(c)}{c.last_published_at ? `, last post ${formatDateTime(c.last_published_at)}` : ""}</p>
            {c.last_error && <p className="text-destructive">{c.last_error}</p>}
          </div>
        ))}
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Post status">
        {BRAND_VIEWS.map((v) => (
          <Link key={v} href={`/admin/content/brand?view=${v}`} aria-current={v === view ? "page" : undefined}
            className={cn(buttonVariants({ variant: v === view ? "default" : "outline", size: "sm" }))}>
            {VIEW_LABEL[v]} ({count(v)})
          </Link>
        ))}
      </nav>

      {list.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {view === "review"
            ? s.channels.some((c) => c.enabled)
              ? "Nothing to review. New drafts arrive with the daily run at 5:30 AM IST."
              : "Turn on LinkedIn or Instagram in Brand and schedule to start getting drafts."
            : "Nothing here."}
        </p>
      )}

      <div className="grid gap-4">
        {list.map((p) => {
          const editable = ["review", "approved", "rejected", "failed"].includes(p.status);
          const showImage = p.platform === "instagram" || withImage[p.platform];
          const label = p.kind === "fact" && p.fact_kind ? FACT_LABEL[p.fact_kind] : CARD_LABEL[p.kind];
          const source = p.fact_title ? `About: ${p.fact_title}` : p.story_title ? `News: ${p.story_title}` : "AI tip";
          const design = previews.get(p.id);
          return (
            <Card key={p.id}>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
                <div className="grid gap-1">
                  <CardTitle className="text-base">{NETWORK[p.platform]}, {formatDateTime(p.scheduled_for)}</CardTitle>
                  <CardDescription className="flex flex-wrap items-center gap-2">
                    <Badge variant={p.status === "failed" ? "destructive" : p.status === "published" ? "default" : "secondary"}>
                      {STATUS_LABEL[p.status]}
                    </Badge>
                    <span>{source}</span>
                  </CardDescription>
                </div>
                <DecideButtons postId={p.id} status={p.status} />
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-[220px_1fr]">
                {showImage ? (
                  <div className="grid content-start gap-2">
                    {design?.link && design.current ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a signed link to the private bucket, valid for an hour
                      <img src={design.link} alt={`The Designer's preview of this post's image: ${p.image_headline ?? ""}`}
                        width={220} height={275} className="rounded-md border" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element -- inline SVG preview, not a remote image
                      <img
                        src={svgDataUrl(brandCardSvg({
                          academyName: s.profile.academy_name, headline: p.image_headline || p.body.split("\n")[0]!.slice(0, 80),
                          subline: p.image_subline, label, footer: cardFooter(s.profile.website_url), color: s.profile.brand_color,
                        }))}
                        alt={`Image for this post: ${p.image_headline ?? ""}`}
                        width={220} height={275} className="rounded-md border"
                      />
                    )}
                    {design && <DesignNotes design={design} />}
                  </div>
                ) : <div className="hidden md:block" />}
                <div className="grid gap-3 text-sm">
                  {editable ? (
                    <EditPostForm post={p} />
                  ) : (
                    <p className="whitespace-pre-line">{composePost(p.platform, p.body, p.hashtags)}</p>
                  )}
                  {p.admin_note && p.status === "redraft" && <p className="text-muted-foreground">Your note: {p.admin_note}</p>}
                  {p.last_error && <p className="text-destructive">{p.last_error}</p>}
                  {p.permalink && (
                    <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                      Open on {NETWORK[p.platform]}
                    </a>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}

/** The Designer's checks under the card (agent team R4). */
function DesignNotes({ design }: { design: BrandPreview & { link: string | null } }) {
  const findings = design.design_findings ?? [];
  return (
    <div className="grid gap-1 text-xs">
      <p className="text-muted-foreground">
        {!design.current
          ? "Designer's checks of an earlier version (the post was edited since)"
          : design.link
            ? "Designer's preview"
            : design.preview_path
              ? "Designer's checks (the preview image can't be shown here)"
              : "Designer's checks (no image was uploaded)"}
        {`, ${formatDateTime(design.previewed_at)}`}
      </p>
      {findings.length === 0 ? (
        <p className="text-success">The card passed every check.</p>
      ) : (
        <ul className="list-disc pl-4 text-destructive">
          {findings.map((f) => <li key={f}>{f}</li>)}
        </ul>
      )}
    </div>
  );
}
