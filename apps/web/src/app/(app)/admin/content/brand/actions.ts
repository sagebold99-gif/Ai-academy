"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { decidePostSchema, saveChannelSchema, saveFactSchema, saveProfileSchema, updatePostSchema } from "@/lib/validation/brand";

// Every content_admin_brand_* RPC re-checks has_role('admin') in SQL and writes the audit row in the same
// transaction, so these checks are a second line, not the only one.

/** 55000 carries a message written for people (for example "This post already went out"). */
const message = (err: { code?: string; message?: string }) => (err.code === "55000" && err.message ? err.message : dbErrorMessage(err));

export const updatePost = action({ schema: updatePostSchema, roles: ["admin"] }, async ({ postId, body, hashtags, headline, subline }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_brand_update_post", {
    _id: postId, _body: body, _hashtags: hashtags, _image_headline: headline, _image_subline: subline,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/brand");
  return { status: "ok", message: "Saved" };
});

const DONE: Record<string, string> = {
  approve: "Approved. It goes out at its time.",
  unapprove: "Moved back to review",
  reject: "Rejected. It won't go out.",
  redraft: "Sent back. A new version comes with the next daily run.",
};

export const decidePost = action({ schema: decidePostSchema, roles: ["admin"] }, async ({ postId, action: act, note }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_brand_decide", { _id: postId, _action: act, _note: note || null });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/brand");
  return { status: "ok", message: DONE[act] ?? "Done" };
});

export const saveProfile = action({ schema: saveProfileSchema, roles: ["admin"] }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_brand_save_profile", {
    _academy_name: v.academyName, _tagline: v.tagline, _audience: v.audience, _voice: v.voice, _key_messages: v.keyMessages,
    _website_url: v.websiteUrl ?? null, _linkedin_hashtags: v.linkedinHashtags, _instagram_hashtags: v.instagramHashtags,
    _banned_words: v.bannedWords, _brand_color: v.brandColor, _auto_approve: v.autoApprove,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/brand", "layout");
  return { status: "ok", message: "Brand saved" };
});

export const saveChannel = action({ schema: saveChannelSchema, roles: ["admin"] }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_brand_save_channel", {
    _platform: v.platform, _enabled: v.enabled, _post_days: v.postDays, _post_time: v.postTime, _with_image: v.withImage,
    _account_label: v.accountLabel, _token_expires_on: v.tokenExpiresOn ?? null,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/brand", "layout");
  return { status: "ok", message: "Schedule saved" };
});

export const saveFact = action({ schema: saveFactSchema, roles: ["admin"] }, async (v) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("content_admin_brand_save_fact", {
    _id: v.id ?? null, _kind: v.kind, _title: v.title, _body: v.body, _link_url: v.linkUrl ?? null,
    _active: v.active, _use_until: v.useUntil ?? null,
  });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/content/brand/settings");
  return { status: "ok", message: v.id ? "Saved" : "Added" };
});
