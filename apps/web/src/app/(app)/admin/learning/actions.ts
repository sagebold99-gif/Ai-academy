"use server";
import { revalidatePath } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import {
  answerQuestionSchema, closeQuestionSchema, decideDraftSchema, requestDraftSchema, saveFirstWeekSchema, saveLearnSettingsSchema, saveLiveRemindersSchema,
  saveSuggestCardSchema, saveSuggestEmailSchema,
} from "@/lib/validation/ops";

// learn_admin_* re-check has_role('admin') in SQL and write the audit row in the same transaction.
const message = (err: { code?: string; message?: string }) =>
  ["55000", "22023", "23514", "23505", "P0002"].includes(err.code ?? "") && err.message ? err.message : dbErrorMessage(err);

const done = () => {
  revalidatePath("/admin/learning");
  revalidatePath("/admin/inbox");
};

export const saveLearnSettings = action(
  { schema: saveLearnSettingsSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ tutorEnabled, tutorAutoAnswer, nudgeInactive, nudgeCertificate }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("learn_admin_save_settings", {
      _tutor_enabled: tutorEnabled, _tutor_auto_answer: tutorAutoAnswer, _nudge_inactive: nudgeInactive, _nudge_certificate: nudgeCertificate,
    });
    if (error) return { status: "error", message: message(error) };
    done();
    return { status: "ok", message: "Saved" };
  },
);

export const saveLiveReminders = action(
  { schema: saveLiveRemindersSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ liveReminders }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("learn_admin_save_live_reminders", { _on: liveReminders });
    if (error) return { status: "error", message: message(error) };
    done();
    return { status: "ok", message: "Saved" };
  },
);

// Superadmin only, checked in SQL: saving an email switched on is the approval of exactly that text.
export const saveFirstWeek = action(
  { schema: saveFirstWeekSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ key, subject, body, enabled }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("learn_owner_save_first_week", { _key: key, _subject: subject, _body: body, _on: enabled });
    if (error) return { status: "error", message: message(error) };
    done();
    return { status: "ok", message: enabled ? "Saved. This email now goes out in these words." : "Saved. This email is off." };
  },
);

// Course suggestions for warm learners (docs/automation/warm-learners.md). The card on a learner's dashboard.
export const saveSuggestCard = action(
  { schema: saveSuggestCardSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ inApp }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("learn_admin_save_suggest_card", { _on: inApp });
    if (error) return { status: "error", message: message(error) };
    done();
    revalidatePath("/dashboard");
    return { status: "ok", message: inApp ? "Saved. Warm learners now see the card." : "Saved. The card is off." };
  },
);

// Superadmin only, checked in SQL: saving the email switched on is the approval of exactly that text.
export const saveSuggestEmail = action(
  { schema: saveSuggestEmailSchema, roles: ["admin"], rateLimit: LIMITS.settings },
  async ({ subject, body, enabled }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("learn_owner_save_suggest_email", { _subject: subject, _body: body, _on: enabled });
    if (error) return { status: "error", message: message(error) };
    done();
    return { status: "ok", message: enabled ? "Saved. This email now goes out in these words." : "Saved. This email is off." };
  },
);

export const requestDraft = action({ schema: requestDraftSchema, roles: ["admin"], rateLimit: LIMITS.submit }, async ({ lessonId, kind, brief }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("learn_admin_request_draft", { _lesson: lessonId, _kind: kind, _brief: brief || null });
  if (error) return { status: "error", message: message(error) };
  done();
  return { status: "ok", message: "Asked. The draft shows up here within about an hour." };
});

export const decideDraft = action({ schema: decideDraftSchema, roles: ["admin"] }, async ({ draftId, action: act, note }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("learn_admin_draft_decide", { _id: draftId, _action: act, _note: note || null });
  if (error) return { status: "error", message: message(error) };
  done();
  revalidatePath("/learn", "layout");
  const said = { accept: "Accepted. It's in the lesson now.", reject: "Rejected", redo: "Sent back with your note" } as const;
  return { status: "ok", message: said[act] };
});

export const answerQuestion = action({ schema: answerQuestionSchema, roles: ["admin"] }, async ({ questionId, answer }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("learn_admin_question_answer", { _id: questionId, _answer: answer });
  if (error) return { status: "error", message: message(error) };
  done();
  return { status: "ok", message: "Sent to the learner" };
});

export const closeQuestion = action({ schema: closeQuestionSchema, roles: ["admin"] }, async ({ questionId }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("learn_admin_question_close", { _id: questionId });
  if (error) return { status: "error", message: message(error) };
  done();
  return { status: "ok", message: "Closed without an answer" };
});
