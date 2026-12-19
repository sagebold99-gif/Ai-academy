import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { BrandSettings } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { ChannelForm, FactForm, ProfileForm } from "./forms";

export const metadata: Metadata = { title: "Brand and schedule" };

const NETWORK = { linkedin: "LinkedIn", instagram: "Instagram" } as const;

export default async function BrandSettingsPage() {
  await requireRole(["admin"], "/admin/content/brand/settings");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("content_admin_brand_settings");
  if (error) throw new Error("Failed to load settings");
  const s = data as BrandSettings;

  return (
    <>
      <div>
        <Link href="/admin/content/brand" className="text-sm text-muted-foreground hover:underline">← Social posts</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Brand and schedule</h1>
        <p className="text-sm text-muted-foreground">
          What the agents may say about the academy, and when each network gets a post. Connecting the accounts
          themselves is in docs/content-engine/branding-agents.md.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Academy facts</CardTitle>
          <CardDescription>
            Courses, offers, announcements and milestones. Posts about the academy only restate these, so keep them
            accurate. Each one is used at most once every 14 days per network.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {s.facts.map((f) => (
            <div key={f.id} className="grid gap-1 border-b pb-4">
              <FactForm fact={f} />
              <p className="text-xs text-muted-foreground">
                Used {f.times_used} {f.times_used === 1 ? "time" : "times"}{f.last_used_at ? `, last ${formatDateTime(f.last_used_at)}` : ""}
              </p>
            </div>
          ))}
          <div className="grid gap-2">
            <p className="text-sm font-medium">Add a fact</p>
            <FactForm />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {s.channels.map((c) => (
          <Card key={c.platform}>
            <CardHeader>
              <CardTitle className="text-base">{NETWORK[c.platform]}</CardTitle>
              <CardDescription>
                {c.platform === "instagram"
                  ? "One image post with a caption per slot."
                  : "One text post per slot, with the branded image if you want it."}
                {c.last_error ? ` Problem: ${c.last_error}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent><ChannelForm channel={c} /></CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Brand voice</CardTitle>
          <CardDescription>The agents follow this for every post.</CardDescription>
        </CardHeader>
        <CardContent><ProfileForm profile={s.profile} /></CardContent>
      </Card>
    </>
  );
}
