"use server";
import { revalidatePath, updateTag } from "next/cache";
import { NEWS_TAG } from "@/lib/news";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import {
  decideVideoSchema,
  istToIso,
  makeVideoSchema,
  retryYoutubeSchema,
  saveVideoSettingsSchema,
  saveNewsSettingsSchema,
  saveReelsTrialSchema,
  saveYoutubeSettingsSchema,
  updateVideoSchema,
  updateYoutubeSchema,
} from "@/lib/validation/video";

// Every content_admin_video_* RPC re-checks has_role('admin') in SQL and writes the audit row in the same
// transaction, so these checks are a second line, not the only one.

/** 55000 and 23505 carry messages written for people (for example "This story already has a video"). */
const message = (err: { code?: string; message?: string }) =>
  (err.code === "55000" || err.code === "23505" || err.code === "23514") && err.message ? err.message : dbErrorMessage(err);

export const makeVideo = action({ schema: makeVideoSchema, roles: ["admin"], rateLimit: LIMITS.submit }, async ({ storyId }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_video_make", { _story: storyId });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content", "layout");
  return { status: "ok", message: "Queued. It is made on the next video run." };
});

export const updateVideo = action({ schema: updateVideoSchema, roles: ["admin"] }, async ({ videoId, caption, hashtags }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_video_update", { _id: videoId, _caption: caption, _hashtags: hashtags });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/videos");
  return { status: "ok", message: "Saved" };
});

const DONE: Record<string, string> = {
  approve: "Approved. It goes out at its time.",
  unapprove: "Moved back to review",
  reject: "Rejected. It won't go out.",
  remake: "Sent back. A new version comes with the next video run.",
};

export const decideVideo = action({ schema: decideVideoSchema, roles: ["admin"] }, async ({ videoId, action: act, note, when }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_video_decide", {
    _id: videoId, _action: act, _note: note || null, _when: act === "approve" && when ? istToIso(when) : null,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/videos");
  return { status: "ok", message: DONE[act] ?? "Done" };
});

export const saveVideoSettings = action({ schema: saveVideoSettingsSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_video_save_settings", {
    _auto_render: v.autoRender, _per_day: v.perDay, _slots: v.slots, _language: "en", _voice: v.voice, _speed: v.speed,
    _cta: v.cta, _hashtags: v.hashtags, _instagram_enabled: v.instagramEnabled,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/videos");
  return { status: "ok", message: "Settings saved" };
});

// Stage C3: YouTube. content_admin_youtube_* re-check the admin role and write the audit row too.
export const updateYoutube = action({ schema: updateYoutubeSchema, roles: ["admin"] }, async ({ videoId, title, description }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_youtube_update", { _id: videoId, _title: title, _description: description });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/videos");
  return { status: "ok", message: "Saved" };
});

export const retryYoutube = action({ schema: retryYoutubeSchema, roles: ["admin"] }, async ({ videoId }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_youtube_retry", { _id: videoId });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/videos");
  return { status: "ok", message: "It tries again on the next posting run." };
});

export const saveYoutubeSettings = action({ schema: saveYoutubeSettingsSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_youtube_save_settings", {
    _enabled: v.enabled, _privacy: v.privacy, _category: v.category, _synthetic: v.synthetic, _link: v.link || null,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/videos");
  return { status: "ok", message: "YouTube settings saved" };
});

// Stage C4: the public AI news page (/news).
export const saveNewsSettings = action({ schema: saveNewsSettingsSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ enabled }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_news_save_settings", { _enabled: enabled });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/videos");
  updateTag(NEWS_TAG);
  return { status: "ok", message: enabled ? "The AI news page is on" : "The AI news page is off" };
});

export const saveReelsTrial = action({ schema: saveReelsTrialSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ mode }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_reels_trial_save", { _mode: mode === "" ? null : mode });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/videos");
  return { status: "ok", message: "Saved. New Reels go out this way." };
});
