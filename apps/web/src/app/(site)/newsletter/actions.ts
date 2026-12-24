"use server";
import { action, dbErrorMessage } from "@/lib/action";
import { marketingRpc } from "@/lib/marketing";
import { createClient } from "@/lib/supabase/server";
import { newsletterSignupSchema, newsletterTokenSchema } from "@/lib/validation/newsletter";

// The newsletter is public: no sign-in. The database limits sign-ups (per address, per person and for the whole site)
// and answers the same way whether or not an address is already on the list.
export const subscribeNewsletter = action({ schema: newsletterSignupSchema, roles: "public" }, async ({ email }) => {
  const supabase = await createClient();
  const { error } = await marketingRpc(supabase, "newsletter_subscribe", { _email: email });
  if (error) return { status: "error", message: error.code === "22023" && error.message ? error.message : dbErrorMessage(error) };
  return {
    status: "ok",
    message: "Thanks. Check your inbox: unless this address is already on the list, we've sent a link to confirm. Nothing comes until you confirm.",
  };
});

export const confirmNewsletter = action({ schema: newsletterTokenSchema, roles: "public" }, async ({ token }) => {
  const supabase = await createClient();
  const { data, error } = await marketingRpc(supabase, "newsletter_confirm", { _token: token });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  if (!data) return { status: "error", message: "This link has expired or isn't valid. Sign up again to get a new one." };
  return { status: "ok", message: "You're subscribed. The newsletter comes on Fridays." };
});

export const unsubscribeNewsletter = action({ schema: newsletterTokenSchema, roles: "public" }, async ({ token }) => {
  const supabase = await createClient();
  const { data, error } = await marketingRpc(supabase, "newsletter_unsubscribe", { _token: token });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  if (!data) return { status: "error", message: "This link isn't valid. If the newsletter keeps coming, reply to it and we'll take you off." };
  return { status: "ok", message: "You're unsubscribed. You won't get the newsletter again." };
});
