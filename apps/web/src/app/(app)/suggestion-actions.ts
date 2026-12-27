"use server";
import { revalidatePath } from "next/cache";
import { LIMITS, action, dbErrorMessage } from "@/lib/action";
import { getSessionUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { courseEmailsSchema, courseSlug, hideSuggestionSchema } from "@/lib/validation/suggestions";

// Course suggestions (docs/automation/warm-learners.md). The database checks the caller again in every function.

/** The learner's own tick for "Email me course suggestions". Off also drops a suggestion still waiting to go out. */
export const setCourseEmails = action({ schema: courseEmailsSchema, rateLimit: LIMITS.settings }, async ({ on }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("learn_set_my_offers", { _on: on });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/profile");
  revalidatePath("/dashboard");
  return { status: "ok", message: on ? "Saved. We'll email you a course suggestion now and then." : "Saved. No course suggestions by email." };
});

/** "Not now" on the dashboard card: that course is not suggested to this learner again. */
export const hideSuggestion = action({ schema: hideSuggestionSchema, rateLimit: LIMITS.settings }, async ({ slug }) => {
  const supabase = await createClient();
  const { error } = await supabase.rpc("learn_hide_suggestion", { _slug: slug });
  if (error) return { status: "error", message: dbErrorMessage(error) };
  revalidatePath("/dashboard");
  return { status: "ok", message: "Hidden" };
});

/**
 * Notes that the signed-in person opened a course page or its checkout, so the course they look at most can be
 * suggested to them. Does nothing for visitors who are not signed in, and never throws: a page must not break on it.
 */
export async function noteCourseView(slug: string, checkout = false): Promise<void> {
  try {
    const parsed = courseSlug.safeParse(slug);
    if (!parsed.success) return;
    const user = await getSessionUser();
    if (!user || user.profile.is_suspended) return;
    const supabase = await createClient();
    await supabase.rpc("learn_note_course_view", { _slug: parsed.data, _checkout: checkout === true });
  } catch {
    // Nothing to do: the visit is simply not counted.
  }
}
