"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { botToken, prepareBot } from "@/lib/ops/telegram";
import { createClient } from "@/lib/supabase/server";
import { agentRouteSchema, claimSuperadminSchema, connectPhoneSchema, helpTestSchema, llmBudgetSchema, saveOpsSettingsSchema, setAgentSchema, setLevelSchema, stopSwitchSchema } from "@/lib/validation/ops";

// ops_admin_* re-check has_role('admin') in SQL and write the audit row in the same transaction.
const message = (err: { code?: string; message?: string }) =>
  (err.code === "55000" || err.code === "P0002") && err.message ? err.message : dbErrorMessage(err);

export const setAgent = action({ schema: setAgentSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ key, enabled }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_admin_set_agent", { _key: key, _enabled: enabled });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/team");
  revalidatePath("/admin/inbox");
  return { status: "ok", message: enabled ? "On. It runs at its next scheduled time." : "Paused. Its runs are skipped until you turn it on." };
});

export const saveOpsSettings = action(
  { schema: saveOpsSettingsSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ digestEnabled, replaceReviewMail }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("ops_admin_save_settings", { _digest_enabled: digestEnabled, _replace_review_mail: replaceReviewMail });
    if (error) return { status: "error", message: message(error) };
    revalidatePath("/admin/team");
    return { status: "ok", message: "Saved" };
  },
);

// Version 2: the first admin who asks becomes the superadmin while there is none (ops_admin_claim_superadmin re-checks).
export const claimSuperadmin = action({ schema: claimSuperadminSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async () => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_admin_claim_superadmin");
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/team");
  revalidatePath("/admin/approvals");
  return { status: "ok", message: "You are the superadmin. Agent work now waits for your approval on Approvals." };
});

/** A one-time link that ties the superadmin's private Telegram chat to the approval desk. The database hands out the code. */
export const connectPhone = action({ schema: connectPhoneSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async () => {
  const token = botToken();
  if (!token) return { status: "error", message: "TELEGRAM_BOT_TOKEN is missing in the website's settings, or is not a bot token." };
  const supabase = await createClient();
  const { data: code, error } = await supabase.rpc("ops_owner_desk_code");
  if (error) return { status: "error", message: message(error) };
  try {
    const bot = await prepareBot(token);
    return { status: "ok", message: "Open this link on your phone within 15 minutes and press Start.", data: { url: `https://t.me/${bot}?start=${code}` } };
  } catch (e) {
    return { status: "error", message: e instanceof Error ? `${e.message}. Check the token and try again.` : "Telegram can't be reached." };
  }
});

export const disconnectPhone = action({ schema: connectPhoneSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async () => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_desk_unlink");
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/team");
  return { status: "ok", message: "Disconnected. Buttons in old messages no longer work." };
});

export const setStop = action({ schema: stopSwitchSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ stop }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_stop", { _stop: stop });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/team");
  return { status: "ok", message: stop ? "Stopped. Nothing goes out by itself." : "Running again. Approved work whose time has come goes out now." };
});

/** One team's share of the LLM hub's daily calls. ops_llm_budget_set re-checks the superadmin and writes the audit row. */
export const setLlmBudget = action({ schema: llmBudgetSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ team, calls }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_llm_budget_set", { _team: team, _calls: calls });
  if (error) return { status: "error", message: error.code === "22023" && error.message ? error.message : message(error) };
  revalidatePath("/admin/team");
  return { status: "ok", message: `Saved: ${calls} calls a day from now on.` };
});

/** One agent's model route. ops_agent_route_set re-checks the superadmin, the route list and the private rule, and writes the audit row. */
export const setAgentRoute = action({ schema: agentRouteSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ agent, route }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_agent_route_set", { _agent: agent, _route: route });
  if (error) return { status: "error", message: error.code === "22023" && error.message ? error.message : message(error) };
  revalidatePath("/admin/team");
  return { status: "ok", message: `Saved: its next run uses ${route}.` };
});

/** What may go out without the superadmin. ops_owner_set_level re-checks who asks, the step and the evidence. */
export const setLevel = action({ schema: setLevelSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ what, level, anyway }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_set_level", { _action: what, _level: level, _anyway: anyway });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/team");
  revalidatePath("/admin/approvals");
  return { status: "ok", message: level === "ask" ? "Saved. Every one asks you again." : "Saved. It counts for new requests from now on." };
});

export const setHelpTest = action({ schema: helpTestSchema, roles: ["admin"], rateLimit: LIMITS.settings }, async ({ start }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_owner_help_test", { _start: start });
  if (error) return { status: "error", message: message(error) };
  revalidatePath("/admin/team");
  return { status: "ok", message: start ? "Started. It runs in the background, 30 requests a day." : "Stopped." };
});
