import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { r2KeyFor, signedR2Link, VIDEO_LINK_SECONDS } from "@/lib/video/r2";

// A lesson's R2 video, for whoever may watch it. Access is decided by RLS on lesson_content (the same rule the
// lesson page uses): enrolled learners, staff, and anyone for a free-preview lesson. The answer is a redirect to a
// link that stops working after 10 minutes; the player asks here again when it expires, so playback carries on.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const notFound = () => new Response("Not found", { status: 404, headers: NO_STORE });

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/video/[lessonId]">) {
  const { lessonId } = await ctx.params;
  if (!UUID.test(lessonId)) return notFound();

  const supabase = await createClient();
  const { data } = await supabase.from("lesson_content").select("video_provider, video_ref").eq("lesson_id", lessonId).maybeSingle();
  // No row: no such lesson, or this person may not watch it. Same answer for both.
  if (!data?.video_ref || data.video_provider !== "url") return notFound();
  const key = r2KeyFor(data.video_ref);
  if (!key) return notFound();

  // Before the R2 read key is set, keep the old public address so videos still play.
  const target = signedR2Link(key, VIDEO_LINK_SECONDS) ?? data.video_ref;
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: target } });
}
