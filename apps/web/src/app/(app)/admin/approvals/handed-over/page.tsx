import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/dal";
import type { HandOvers, Superadmin } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { HandedOverHeading, HandedOverView } from "./view";

export const metadata: Metadata = { title: "Handed over" };

export default async function HandedOverPage() {
  await requireRole(["admin"], "/admin/approvals/handed-over");
  const supabase = await createClient();
  const [res, owner] = await Promise.all([supabase.rpc("ops_admin_hand_overs"), supabase.rpc("ops_superadmin")]);
  if (res.error) {
    return (
      <>
        <HandedOverHeading />
        <p className="text-sm text-muted-foreground">
          {res.error.code === "PGRST202" || res.error.code === "42883" ? "This page starts once the hand-over update is on this database." : "This can't be read right now. Please reload the page."}
        </p>
      </>
    );
  }
  return <HandedOverView h={res.data as unknown as HandOvers} canDecide={((owner.data ?? []) as Superadmin[])[0]?.is_me ?? false} />;
}
