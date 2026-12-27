import "server-only";
import { canSearch, runResources } from "@academy/content/learner-work";
import type { LessonResource } from "@/lib/database.types";
import type { AdaDb } from "@/lib/ada/tools";
import { LEARN_KINDS, type LearnKind } from "@/lib/ada/types";
import { learnerLlm } from "@/lib/ops/learner-llm";
import { serviceTaskRepo } from "@/lib/ops/service-repos";
import { serviceDb } from "@/lib/supabase/service";

// "More ways to learn this" (docs/automation/desk-tools.md): Ada finds web resources for a lesson and checks each link.

/** Tavily's key. Without it Ada searches Wikipedia and GitHub only; videos and articles need it. */
const searchKey = () => process.env.TAVILY_API_KEY?.trim() || undefined;

export const webOptions = () => ({ searchKey: searchKey() });

/** The kinds Ada can look for with the settings this site has. */
export const resourceKinds = (): LearnKind[] => LEARN_KINDS.filter((k) => canSearch(k, webOptions()));

/** The lesson's resources, or null before migration 20270108000000. The kind they like comes first. */
export async function lessonResources(db: AdaDb, lessonId: string): Promise<LessonResource[] | null> {
  const { data, error } = await db.rpc("learn_lesson_resources", { _lesson: lessonId });
  return error ? null : ((data ?? []) as LessonResource[]);
}

/** Runs the queued search now, so the learner isn't left waiting. If it can't, the operations clock picks it up. */
export async function searchNow(): Promise<void> {
  const db = serviceDb();
  const llm = learnerLlm();
  if (!db || !llm) return;
  try {
    await runResources({ tasks: serviceTaskRepo(db), llm, web: webOptions(), limit: 1, log: (m) => console.log(`[learn-more] ${m}`) });
  } catch {
    // The task keeps its error and is tried again.
  }
}
