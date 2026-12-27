import type { Metadata } from "next";
import Link from "next/link";
import { FileText, PlayCircle, Send, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { MetaCard, MetaList } from "@/components/ui/meta-card";
import { requireRole } from "@/lib/auth/dal";
import type { PlanItem, WeekPlan, WeekReport } from "@/lib/database.types";
import { hasOwnDetail, planChannels, type PlanChannel, type PlanSlot } from "@/lib/ops/plan-view";
import { createClient } from "@/lib/supabase/server";
import { cn, formatDate, formatDay, formatNumber, formatTime } from "@/lib/utils";
import { istMondays, planWeekQuerySchema } from "@/lib/validation/ops";
import { DecidePlanButton, MakePlanButton, SkipSlotButton, SlotBriefForm } from "./forms";

export const metadata: Metadata = { title: "Weekly plan" };

const CHANNEL: Record<PlanItem["channel"], { title: string; name: string; icon: LucideIcon }> = {
  video: { title: "Videos (Reel and Short)", name: "video", icon: PlayCircle },
  linkedin: { title: "LinkedIn posts", name: "LinkedIn post", icon: FileText },
  instagram: { title: "Instagram posts", name: "Instagram post", icon: Send },
};
const KIND: Record<PlanItem["kind"], string> = { fact: "Academy news", news: "AI news", tip: "Learning tip", video: "Top AI story of the day" };
const LIVE: Record<string, string> = {
  review: "Waiting for you", redraft: "Being rewritten", approved: "Approved", publishing: "Posting now", published: "Posted",
  rejected: "Rejected", failed: "Failed", queued: "Waiting to be made", rendering: "Being made",
};
const liveLabel = (status: string) => LIVE[status] ?? status;

/** A Monday (YYYY-MM-DD, no time) as "22 Dec". */
const weekLabel = (monday: string) => formatDay(monday, "short");

/** "28 Dec to 3 Jan" for the week that starts on this Monday. */
const weekRange = (monday: string) =>
  `${weekLabel(monday)} to ${weekLabel(new Date(Date.parse(`${monday}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10))}`;
const andList = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

function Report({ r }: { r: WeekReport }) {
  if (!r || r.from === undefined) return null;
  const hour = typeof r.best_hour_ist === "number" ? `${((r.best_hour_ist + 11) % 12) + 1} ${r.best_hour_ist < 12 ? "AM" : "PM"}` : null;
  const linkedin = r.linkedin_posts ?? 0;
  const instagram = r.instagram_posts ?? 0;
  const videos = r.videos ?? 0;
  const quiet = linkedin + instagram + videos + (r.video_views ?? 0) === 0 && !r.top_video && !hour;
  return (
    <MetaCard title={`The week before, ${weekRange(r.from)}`}>
      {quiet ? (
        <p className="text-sm text-muted-foreground">Nothing went out: no posts, no videos and no video views.</p>
      ) : (
        <>
          <MetaList items={[
            { label: "LinkedIn posts", value: formatNumber(linkedin) },
            { label: "Instagram posts", value: formatNumber(instagram) },
            { label: "Videos", value: formatNumber(videos) },
            { label: "Video views", value: formatNumber(r.video_views ?? 0) },
            ...(hour ? [{ label: "Best time for videos", value: `Around ${hour}` }] : []),
            ...(r.top_video ? [{ label: "Best video", value: `${r.top_video.headline} (${formatNumber(r.top_video.views)} views)` }] : []),
          ]} />
          <p className="text-xs text-muted-foreground">From the Analyst. Views come from the daily insights run and can lag a day or two.</p>
        </>
      )}
    </MetaCard>
  );
}

/** One slot inside its day: only what the channel's labels don't already say. */
function Slot({ slot, day, channel, editable }: { slot: PlanSlot; day: string; channel: string; editable: boolean }) {
  const { item, time, kind, status } = slot;
  const name = `${channel}, ${day}, ${formatTime(item.slot_at)}`;
  const what = [kind && KIND[kind], item.fact_title].filter(Boolean).join(": ");
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className={cn("flex min-w-0 flex-col items-start gap-1", item.dropped && "text-muted-foreground")}>
          {time && <span className="tabular-nums">{time}</span>}
          {what && <span className="break-words">{what}</span>}
          {item.dropped && <Badge variant="secondary">Skipped</Badge>}
          {status && <Badge variant="outline">{liveLabel(status)}</Badge>}
        </div>
        {editable && <SkipSlotButton item={item} name={name} />}
      </div>
      {editable && item.channel !== "video" && <SlotBriefForm item={item} name={name} />}
      {!editable && item.brief && <p className="text-xs text-muted-foreground break-words">Brief: {item.brief}</p>}
    </li>
  );
}

function ChannelCard({ c, editable }: { c: PlanChannel; editable: boolean }) {
  const { title, name, icon: Icon } = CHANNEL[c.channel];
  return (
    <MetaCard
      title={title}
      icon={<span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><Icon aria-hidden className="size-5" /></span>}
      meta={[
        { label: "Goes out at", value: andList(c.times) },
        { label: "What", value: c.kind ? KIND[c.kind] : "Changes by day" },
        ...(c.status ? [{ label: "Now", value: liveLabel(c.status) }] : []),
      ]}
    >
      <ul className={cn("grid gap-2 text-sm", editable ? "sm:grid-cols-2 lg:grid-cols-3"
        : c.days.length > 4 ? "grid-cols-2 sm:grid-cols-4 lg:grid-cols-7" : "grid-cols-2 sm:grid-cols-3")}>
        {c.days.map((d) => (
          <li key={d.label} className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-background p-2.5">
            <span className="font-medium">{d.label}</span>
            {(editable || d.slots.some((s) => s.time || hasOwnDetail(s))) && (
              <ul className="flex flex-col gap-2">
                {d.slots.map((s) => <Slot key={s.item.id} slot={s} day={d.label} channel={name} editable={editable} />)}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </MetaCard>
  );
}

export default async function PlanPage({ searchParams }: PageProps<"/admin/plan">) {
  await requireRole(["admin"], "/admin/plan");
  const { week } = planWeekQuerySchema.parse(await searchParams);
  const { thisMonday, nextMonday } = istMondays();
  const supabase = await createClient();
  const plans = await supabase.rpc("ops_admin_plans", { _limit: 8 });
  if (plans.error) throw new Error("Failed to load the weekly plans");
  const list = (plans.data ?? []) as WeekPlan[];
  const current = (week ? list.find((p) => p.week_start === week) : undefined)
    ?? list.find((p) => p.status === "review" && p.week_start >= thisMonday)
    ?? list.find((p) => p.week_start === thisMonday)
    ?? list[0];
  let items: PlanItem[] = [];
  if (current) {
    const res = await supabase.rpc("ops_admin_plan_items", { _plan: current.id });
    if (res.error) throw new Error("Failed to load the plan");
    items = (res.data ?? []) as PlanItem[];
  }
  const editable = current?.status === "review";
  const channels = planChannels(items, editable);
  const has = (m: string) => list.some((p) => p.week_start === m);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Weekly plan</h1>
          <p className="text-sm text-muted-foreground">
            Every Sunday evening the Planner drafts next week. Skip slots or add a brief, then approve the week once:
            the writer and the video maker follow it. Each post and video still waits for your approval before it goes out.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!has(thisMonday) && <MakePlanButton weekStart={thisMonday} label="Plan this week" />}
          {!has(nextMonday) && <MakePlanButton weekStart={nextMonday} label="Plan next week" variant="default" />}
        </div>
      </div>

      {list.length > 1 && (
        <nav aria-label="Weeks" className="flex flex-wrap gap-2 text-sm">
          {list.map((p) => (
            <Link key={p.id} href={`/admin/plan?week=${p.week_start}`}
              aria-current={p.id === current?.id ? "page" : undefined}
              className={cn("rounded-full border border-border px-3 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                p.id === current?.id ? "bg-accent font-medium" : "bg-card hover:bg-accent/50")}>
              {weekRange(p.week_start)}{p.status === "review" ? " · to approve" : ""}
            </Link>
          ))}
        </nav>
      )}

      {!current ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            No plan yet. The Planner makes one every Sunday at 6 PM once the content worker is set up, or press a button above.
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight">{weekRange(current.week_start)}</h2>
                <Badge variant={editable ? "default" : "secondary"}>{editable ? "Waiting for your approval" : "Approved"}</Badge>
              </div>
              <MetaList className="grid-cols-[repeat(2,auto)] justify-start gap-x-8" items={[
                { label: "Slots kept", value: `${current.items - current.dropped} of ${current.items}` },
                ...(!editable && current.decided_at ? [{ label: "Approved on", value: formatDate(current.decided_at) }] : []),
              ]} />
            </div>
            <div className="flex flex-wrap gap-2">
              {editable && <MakePlanButton weekStart={current.week_start} label="Make again" />}
              <DecidePlanButton planId={current.id} approve={editable} />
            </div>
          </Card>
          {channels.length === 0 && <p className="text-sm text-muted-foreground">No slots left this week.</p>}
          {channels.map((c) => <ChannelCard key={c.channel} c={c} editable={editable} />)}
          <Report r={current.report} />
        </>
      )}
    </>
  );
}
