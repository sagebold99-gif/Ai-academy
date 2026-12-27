import type { MyQuestion } from "@/lib/database.types";
import { getSessionUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { instantConfig, INSTANT_PER_DAY } from "@/lib/tutor-instant";
import { TUTOR_PERSONA } from "@/lib/tutor-persona";
import { TutorChat } from "./tutor-chat";

/** Agent team S4: the AI tutor chat under a lesson, for enrolled learners while the owner has the tutor switched on. */
export async function TutorBox({ lessonId }: { lessonId: string }) {
  const supabase = await createClient();
  const on = await supabase.rpc("learn_tutor_enabled");
  if (on.error || on.data !== true) return null;
  const [mine, user] = await Promise.all([supabase.rpc("learn_my_questions", { _lesson: lessonId }), getSessionUser()]);
  const questions = (mine.data ?? []) as MyQuestion[];
  const note = instantConfig()
    ? INSTANT_PER_DAY >= 10
      ? "Answers usually come in seconds. Up to 10 questions a day."
      : `Your first ${INSTANT_PER_DAY} questions each day are usually answered in seconds, later ones within a few hours. Up to 10 a day.`
    : "Answers usually come within a few hours, and we email you. Up to 10 questions a day.";
  return <TutorChat lessonId={lessonId} userId={user?.id ?? null} persona={TUTOR_PERSONA} questions={questions} note={note} />;
}
