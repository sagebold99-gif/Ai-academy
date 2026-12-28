import type { Metadata } from "next";
import { persona } from "@academy/shared/personas";
import { requireRole } from "@/lib/auth/dal";
import type { Activity, Superadmin, Trace } from "@/lib/database.types";
import { periodOf } from "@/lib/ops/activity-view";
import { createClient } from "@/lib/supabase/server";
import { ActivityHeading, ActivityView } from "./view";

export const metadata: Metadata = { title: "Agent activity" };

export default async function ActivityPage({ searchParams }: PageProps<"/admin/activity">) {
  await requireRole(["admin"], "/admin/activity");
  const q = await searchParams;
  const days = periodOf(q.days);
  const agent = typeof q.agent === "string" && persona(q.agent) ? q.agent : null;
  const supabase = await createClient();
  const [res, work, owner] = await Promise.all([
    supabase.rpc("ops_admin_activity", { _days: days }),
    supabase.rpc("ops_admin_traces", { _days: days, _agent: agent, _limit: 20 }),
    supabase.rpc("ops_superadmin"),
  ]);
  const isOwner = ((owner.data ?? []) as Superadmin[])[0]?.is_me ?? false;
  if (res.error || work.error) {
    const code = (res.error ?? work.error)?.code;
    return (
      <>
        <ActivityHeading />
        <p className="text-sm text-muted-foreground">
          {code === "PGRST202" || code === "42883" ? "This page starts once the agent activity update is on this database." : "The activity can't be read right now. Please reload the page."}
        </p>
      </>
    );
  }
  return <ActivityView a={res.data as unknown as Activity} traces={work.data as unknown as Trace[]} days={days} agent={agent} isOwner={isOwner} />;
}
