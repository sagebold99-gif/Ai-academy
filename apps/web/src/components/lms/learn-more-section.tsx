import { hasAnyRole } from "@academy/shared/rbac";
import { getSessionUser } from "@/lib/auth/dal";
import { lessonResources, resourceKinds } from "@/lib/learn-more";
import { createClient } from "@/lib/supabase/server";
import { LearnMore } from "./learn-more";

/** "More ways to learn this" under a lesson. Nothing shows before migration 20270108000000 or while the tutor is off. */
export async function LearnMoreSection({ lessonId }: { lessonId: string }) {
  const supabase = await createClient();
  const [items, on, user] = await Promise.all([lessonResources(supabase, lessonId), supabase.rpc("learn_tutor_enabled"), getSessionUser()]);
  if (items === null || !user || on.error || on.data !== true) return null;
  return <LearnMore lessonId={lessonId} kinds={resourceKinds()} found={items} canRemove={hasAnyRole(user.roles, ["admin"])} />;
}
