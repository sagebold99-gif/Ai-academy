import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { PlanItem, WeekPlan, WeekReport } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { istMondays, planWeekQuerySchema } from "@/lib/validation/ops";
import { DecidePlanButton, MakePlanButton, PlanItemForm } from "./forms";

export const metadata: Metadata = { title: "Weekly plan" };

const CHANNEL: Record<PlanItem["channel"], string> = { linkedin: "LinkedIn post", instagram: "Instagram post", video: "Video (Reel and Short)" };
const KIND: Record<PlanItem["kind"], string> = { fact: "Academy news", news: "AI news", tip: "Learning tip", video: "Top AI story of the day" };
const LIVE: Record<string, string> = {
  review: "Waiting for you", redraft: "Being rewritten", approved: "Approved", publishing: "Posting now", published: "Posted",
  rejected: "Rejected", failed: "Failed", queued: "Waiting to be made", rendering: "Being made",
};

const day = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const weekLabel = (monday: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${monday}T00:00:00Z`));
const n = new Intl.NumberFormat("en-IN");

function Report({ r }: { r: WeekReport }) {
  if (!r || r.from === undefined) return null;
  const hour = typeof r.best_hour_ist === "number" ? `${((r.best_hour_ist + 11) % 12) + 1} ${r.best_hour_ist < 12 ? "AM" : "PM"}` : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">The week before, from the Analyst</CardTitle>
        <CardDescription>Week of {weekLabel(r.from)}. Video views come from the daily insights run and can lag a day or two.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
        <p>LinkedIn posts out: <b>{n.format(r.linkedin_posts ?? 0)}</b></p>
        <p>Instagram posts out: <b>{n.format(r.instagram_posts ?? 0)}</b></p>
        <p>Videos out: <b>{n.format(r.videos ?? 0)}</b></p>
        <p>Video views: <b>{n.format(r.video_views ?? 0)}</b></p>
        {r.top_video && <p className="sm:col-span-2">Best video: {r.top_video.headline} ({n.format(r.top_video.views)} views)</p>}
        {hour && <p className="sm:col-span-2">Videos posted around {hour} did best.</p>}
      </CardContent>
    </Card>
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
  const byDay = new Map<string, PlanItem[]>();
  for (const it of items) {
    const key = day.format(new Date(it.slot_at));
    byDay.set(key, [...(byDay.get(key) ?? []), it]);
  }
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
        <div className="flex flex-wrap gap-2 text-sm">
          {list.map((p) => (
            <Link key={p.id} href={`/admin/plan?week=${p.week_start}`}
              className={cn("rounded-full border px-3 py-1", p.id === current?.id ? "bg-accent" : "hover:bg-accent/50")}>
              Week of {weekLabel(p.week_start)}{p.status === "review" ? " · to approve" : ""}
            </Link>
          ))}
        </div>
      )}

      {!current ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            No plan yet. The Planner makes one every Sunday at 6 PM once the content worker is set up, or press a button above.
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base">Week of {weekLabel(current.week_start)}</CardTitle>
                <CardDescription>
                  {current.status === "approved" ? "Approved. The agents follow it." : "Waiting for your approval."}{" "}
                  {current.items - current.dropped} of {current.items} slots kept.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                {editable && <MakePlanButton weekStart={current.week_start} label="Make again" />}
                <DecidePlanButton planId={current.id} approve={editable} />
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              {items.length === 0 && <p className="text-sm text-muted-foreground">No slots left this week.</p>}
              {[...byDay.entries()].map(([label, rows]) => (
                <div key={label} className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold">{label}</h2>
                  {rows.map((it) => (
                    <div key={it.id} className={cn("flex flex-col gap-1 rounded-md border p-3", it.dropped && "opacity-60")}>
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="tabular-nums text-muted-foreground">{time.format(new Date(it.slot_at))}</span>
                        <span className="font-medium">{CHANNEL[it.channel]}</span>
                        <span>{KIND[it.kind]}{it.fact_title ? `: ${it.fact_title}` : ""}</span>
                        {it.dropped && <Badge variant="secondary">Skipped</Badge>}
                        {it.live_status && <Badge variant="outline">{LIVE[it.live_status] ?? it.live_status}</Badge>}
                      </div>
                      {!editable && it.brief && <p className="text-xs text-muted-foreground">Brief: {it.brief}</p>}
                      {editable && <PlanItemForm item={it} />}
                    </div>
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>
          <Report r={current.report} />
        </>
      )}
    </>
  );
}
