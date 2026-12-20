import type { Metadata } from "next";
import Link from "next/link";
import { SQUAD_LABEL, SQUADS } from "@academy/shared/agents";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { AgentRun, OpsSettings, TeamAgent } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { AgentSwitch, DigestSettingsForm } from "./forms";

export const metadata: Metadata = { title: "Agent team" };

function state(a: TeamAgent): { label: string; variant: "default" | "secondary" | "outline" | "destructive" } {
  if (!a.built) return { label: "Later stage", variant: "outline" };
  if (a.stopped_at) return { label: "Stopped after failing", variant: "destructive" };
  if (!a.enabled) return { label: "Paused", variant: "secondary" };
  if (!a.last_run_at) return { label: "On, not run yet", variant: "secondary" };
  return { label: "On", variant: "default" };
}

export default async function TeamPage() {
  await requireRole(["admin"], "/admin/team");
  const supabase = await createClient();
  const [team, runs, settings] = await Promise.all([
    supabase.rpc("ops_admin_team"),
    supabase.rpc("ops_admin_runs", { _agent: null, _limit: 15 }),
    supabase.rpc("ops_admin_settings"),
  ]);
  if (team.error || runs.error || settings.error) throw new Error("Failed to load the agent team");
  const agents = (team.data ?? []) as TeamAgent[];
  const recent = (runs.data ?? []) as AgentRun[];
  const s = ((settings.data ?? []) as OpsSettings[])[0] ?? { digest_enabled: false, digest_replaces_review_mail: true, last_digest_on: null };
  const names = new Map(agents.map((a) => [a.key, a.name]));

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Agent team</h1>
        <p className="text-sm text-muted-foreground">
          Each agent does one job on a schedule. Anything public, personal or money-related waits in the{" "}
          <Link href="/admin/inbox" className="underline">inbox</Link> for you. An agent that fails 3 runs in a row stops itself.
          Plan: <code>docs/automation/agent-team.md</code>.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daily digest</CardTitle>
          <CardDescription>
            {s.digest_enabled ? "On." : "Off."} {s.last_digest_on ? `Last sent ${s.last_digest_on}.` : "Not sent yet."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DigestSettingsForm settings={s} />
        </CardContent>
      </Card>

      {SQUADS.map((squad) => {
        const list = agents.filter((a) => a.squad === squad);
        if (list.length === 0) return null;
        return (
          <Card key={squad}>
            <CardHeader>
              <CardTitle className="text-base">{SQUAD_LABEL[squad]}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col divide-y">
              {list.map((a) => {
                const st = state(a);
                return (
                  <div key={a.key} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{a.name}</span>
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">{a.job}</p>
                      {a.built && (
                        <p className="text-xs text-muted-foreground">
                          {a.last_run_at ? `Last run ${formatDateTime(a.last_run_at)}` : "No runs yet"}
                          {a.last_ok_at ? ` · last good run ${formatDateTime(a.last_ok_at)}` : ""}
                          {` · ${a.runs_7d} runs in 7 days`}
                          {a.failed_7d > 0 ? `, ${a.failed_7d} failed` : ""}
                        </p>
                      )}
                      {a.last_error && <p className="text-xs text-destructive">Last error: {a.last_error}</p>}
                    </div>
                    {a.built && <AgentSwitch agentKey={a.key} enabled={a.enabled} stopped={!!a.stopped_at} />}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        );
      })}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent runs</CardTitle>
          <CardDescription>The last 15 runs across the team.</CardDescription>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">No runs yet. Runs show up once the content worker is set up.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {recent.map((r) => (
                <li key={r.id} className="flex flex-wrap gap-x-2">
                  <span className="tabular-nums text-muted-foreground">{formatDateTime(r.started_at)}</span>
                  <span>{names.get(r.agent_key) ?? r.agent_key}</span>
                  <span className="text-muted-foreground">{r.job}</span>
                  <span className={r.ok === false ? "text-destructive" : "text-muted-foreground"}>
                    {r.ok === null ? "running" : r.ok ? `ok${r.items !== null ? `, ${r.items} done` : ""}` : `failed: ${r.error ?? ""}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
