import type { Metadata } from "next";
import Link from "next/link";
import { DEPARTMENT_LABEL } from "@academy/shared/agents";
import { AUDIENCE_LABEL, DUTY_LABEL, PERSONA_VERSION, persona, type Persona } from "@academy/shared/personas";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { AgentModel, AgentRun, AuditResult, DeptAgent, DepartmentRow, DeskState, HealthCheck, HubCapacityRow, LlmBudgetRow, LlmRoute, OpsSettings, PolicyLevel, PolicyRow, Superadmin, TeamAgent } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatDay } from "@/lib/utils";
import { freshCapacity, providersNear } from "@/lib/ops/hub-capacity";
import { autonomySchema } from "@/lib/validation/ops";
import { AutonomyPanel } from "./autonomy";
import { AgentRouteForm, AgentSwitch, ClaimSuperadminForm, DigestSettingsForm, LlmBudgetForm, PhoneForm, StopForm } from "./forms";

export const metadata: Metadata = { title: "Agent team" };

/** The academy app's daily call limit on the LLM hub (docs/llm-hub.md). */
const HUB_DAILY_CALLS = 500;

const LEVEL: Record<PolicyLevel, string> = { ask: "Asks you", delayed: "Waits, then goes", sampled: "Goes, you check samples", alone: "Works alone" };

function state(a: TeamAgent, anyRun: boolean): { label: string; variant: "default" | "secondary" | "outline" | "destructive" } {
  if (!a.built) return { label: "Later stage", variant: "outline" };
  if (a.stopped_at) return { label: "Stopped after failing", variant: "destructive" };
  if (!a.enabled) return { label: "Paused", variant: "secondary" };
  // No agent has ever run: the worker that runs them isn't set up yet (docs/automation/v2-runtime.md).
  if (!a.last_run_at) return { label: anyRun ? "On, not run yet" : "On, waiting for the worker", variant: "secondary" };
  return { label: "On", variant: "default" };
}

/** An agent's persona (docs/automation/personas.md): its manner, work, rules and hand-offs. */
function PersonaDetails({ p }: { p: Persona }) {
  const list = (title: string, items: readonly string[]) => (
    <div>
      <p className="font-medium text-foreground">{title}</p>
      <ul className="list-disc pl-5">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </div>
  );
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none">Persona: {p.name}, {p.role}</summary>
      <div className="mt-2 flex flex-col gap-2">
        <p>{p.summary} Manner: {p.tone}. {AUDIENCE_LABEL[p.audience]}. {DUTY_LABEL[p.duty]}.</p>
        {list("Work", p.actions)}
        {list("Always", p.dos)}
        {list("Never", p.donts)}
        {list("Hand-offs", p.handoffs)}
        <p><span className="font-medium text-foreground">Waits for you:</span> {p.desk}</p>
        <p>Persona version {PERSONA_VERSION}.</p>
      </div>
    </details>
  );
}

export default async function TeamPage() {
  await requireRole(["admin"], "/admin/team");
  const supabase = await createClient();
  const [team, runs, settings, depts, owner, audit, health, desk, policy, llmBudget, llmRoutes, agentModels, hubCapacity, autonomyRes] = await Promise.all([
    supabase.rpc("ops_admin_agents"),
    supabase.rpc("ops_admin_runs", { _agent: null, _limit: 15 }),
    supabase.rpc("ops_admin_settings"),
    supabase.rpc("ops_admin_departments"),
    supabase.rpc("ops_superadmin"),
    supabase.rpc("ops_admin_audit"),
    supabase.rpc("ops_admin_health"),
    supabase.rpc("ops_admin_desk"),
    supabase.rpc("ops_admin_policy"),
    supabase.rpc("ops_llm_budget"),
    supabase.rpc("ops_admin_routes"),
    supabase.rpc("ops_admin_agent_models"),
    supabase.rpc("ops_hub_capacity"),
    supabase.rpc("ops_admin_autonomy"),
  ]);
  if (team.error || runs.error || settings.error || depts.error || owner.error || audit.error) throw new Error("Failed to load the agent team");
  // Not in the check above: until their migrations are applied, the page still works without these cards.
  const phone = ((desk.data ?? []) as DeskState[])[0] ?? null;
  const rules = (policy.data ?? []) as PolicyRow[];
  // Superadmin only (others get an error and no card), and missing until migration 20261226600000 is applied.
  const budget = (llmBudget.data ?? []) as LlmBudgetRow[];
  const budgetTotal = budget.reduce((n, b) => n + b.daily_calls, 0);
  const usedTotal = budget.reduce((n, b) => n + b.used_today, 0);
  // The worker's latest hub capacity check (superadmin only; missing until migration 20261226700000 is applied).
  const capacity = freshCapacity(hubCapacity.data as HubCapacityRow[] | null);
  const capSnap = capacity?.snapshot ?? null;
  const capNear = capSnap ? providersNear(capSnap) : [];
  // Missing until migration 20261226700000 is applied: the page then shows routes without the form.
  const routeList = (llmRoutes.data ?? []) as LlmRoute[];
  const models = new Map(((agentModels.data ?? []) as AgentModel[]).map((m) => [m.key, m]));
  // Missing until migration 20261228000000 is applied.
  const autonomy = autonomySchema.safeParse(autonomyRes.data).data ?? null;
  const checks = (health.data ?? []) as HealthCheck[];
  const agents = (team.data ?? []) as DeptAgent[];
  const departments = (depts.data ?? []) as DepartmentRow[];
  const sa = ((owner.data ?? []) as Superadmin[])[0] ?? null;
  const lastAudit = ((audit.data ?? []) as AuditResult[])[0] ?? { last_audit: null, last_audit_at: null };
  const recent = (runs.data ?? []) as AgentRun[];
  const s = ((settings.data ?? []) as OpsSettings[])[0] ?? { digest_enabled: false, digest_replaces_review_mail: true, last_digest_on: null };
  const names = new Map(agents.map((a) => [a.key, a.name]));
  const anyRun = recent.length > 0 || agents.some((a) => a.last_run_at);

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Agent team</h1>
        <p className="text-sm text-muted-foreground">
          Seven departments, each agent doing one job. Anything outward, public or money-related waits for the superadmin in the{" "}
          <Link href="/admin/inbox" className="underline">inbox</Link> and on <Link href="/admin/approvals" className="underline">Approvals</Link>.
          An agent that fails 3 runs in a row stops itself. How they work together: <Link href="/admin/activity" className="underline">Agent activity</Link>. Plan: <code>docs/automation/departments.md</code>.
        </p>
        {!anyRun && (
          <p className="mt-2 text-sm text-destructive">
            No agent has run yet. Agents that are switched on wait until the worker that runs them is set up (see the setup checklist).
          </p>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Superadmin</CardTitle>
          <CardDescription>The one person who approves agent work. Other admins can look but not approve.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          {sa ? (
            <p>{sa.full_name ?? sa.email}{sa.is_me ? " (you)" : ""} · {sa.email}</p>
          ) : (
            <>
              <p className="text-destructive">Nobody is the superadmin yet, so agent work can&apos;t be approved.</p>
              <ClaimSuperadminForm />
            </>
          )}
          <p className="text-xs text-muted-foreground">
            Auditor: {lastAudit.last_audit_at
              ? `${lastAudit.last_audit?.problems ? `${lastAudit.last_audit.problems} problem(s)` : "no problems"} at ${formatDateTime(lastAudit.last_audit_at)}`
              : "not run yet"}
            {lastAudit.last_audit && lastAudit.last_audit.problems
              ? ` (${Object.entries(lastAudit.last_audit).filter(([k, v]) => k !== "problems" && v > 0).map(([k, v]) => `${k.replaceAll("_", " ")}: ${v}`).join(", ")})`
              : ""}
          </p>
        </CardContent>
      </Card>

      {phone && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Phone and stop switch</CardTitle>
            <CardDescription>
              {phone.linked_at ? `Telegram connected ${formatDateTime(phone.linked_at)}.` : "Telegram is not connected."} What waits for you comes
              to your phone from 08:00 to 22:00; critical work is decided here only. Plan: <code>docs/automation/approval-desk.md</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            {phone.send_error && phone.linked_at && <p className="text-destructive">The last message was not delivered: {phone.send_error}</p>}
            {sa?.is_me && <PhoneForm connected={!!phone.linked_at} />}
            <div className="flex flex-col gap-2 border-t pt-4">
              <p className={phone.stopped_at ? "text-destructive" : undefined}>
                {phone.stopped_at
                  ? `Stopped since ${formatDateTime(phone.stopped_at)}: posts, videos and automatic tutor answers are held.`
                  : "Running. Stopping holds approved posts and videos, and makes every tutor answer wait for you."}
              </p>
              {sa?.is_me && <StopForm stopped={!!phone.stopped_at} />}
            </div>
            {rules.length > 0 && (
              <details className="border-t pt-4">
                <summary className="cursor-pointer">What asks you, and what may ever go without you ({rules.length} kinds of action)</summary>
                <ul className="mt-2 flex flex-col divide-y">
                  {rules.map((r) => (
                    <li key={r.action} className="flex flex-wrap items-center gap-2 py-2">
                      <span>{r.label}</span>
                      <Badge variant={r.level === "ask" ? "secondary" : "default"}>{LEVEL[r.level]}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {r.ceiling === r.level ? "and stays that way" : `may later become: ${LEVEL[r.ceiling].toLowerCase()}`}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">Anything not on this list asks you.</p>
              </details>
            )}
          </CardContent>
        </Card>
      )}

      {autonomy && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Answers without you</CardTitle>
            <CardDescription>What learners may get before you have seen it. Plan: <code>docs/automation/help-autonomy.md</code>.</CardDescription>
          </CardHeader>
          <CardContent><AutonomyPanel a={autonomy} canChange={sa?.is_me === true} /></CardContent>
        </Card>
      )}

      {checks.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Health</CardTitle>
            <CardDescription>
              {checks.some((c) => !c.ok)
                ? `${checks.filter((c) => !c.ok).length} of ${checks.length} checks need a look.`
                : `All ${checks.length} checks pass.`}{" "}
              Each one looks at a result, not at whether a job ran.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y text-sm">
              {checks.map((c) => (
                <li key={c.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 first:pt-0 last:pb-0">
                  <Badge variant={c.ok ? "secondary" : "destructive"}>{c.ok ? "OK" : "Failing"}</Badge>
                  <span>{c.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {[c.detail, c.failing_since ? `since ${formatDateTime(c.failing_since)}` : null].filter(Boolean).join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {budget.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Model budget today</CardTitle>
            <CardDescription>
              The LLM hub allows the academy {HUB_DAILY_CALLS} model calls a day, from 00:00 UTC (5:30 AM IST). Each team uses its share; when
              it is used, that team&apos;s work waits for the next day. Tutor and help desk calls are counted but never held back.{" "}
              {usedTotal} of {budgetTotal} used so far today.
              {budgetTotal > HUB_DAILY_CALLS ? ` The shares add up to more than the hub's ${HUB_DAILY_CALLS}, so the hub may refuse calls late in the day.` : ""}{" "}
              Plan: <code>docs/automation/llm-budget.md</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y text-sm">
            {budget.map((b) => (
              <div key={b.team} className="flex flex-wrap items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{b.label}</span>
                    {!b.live && b.used_today >= b.daily_calls && <Badge variant="secondary">Used for today</Badge>}
                  </div>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {b.used_today} / {b.daily_calls} calls today
                  </span>
                </div>
                {sa?.is_me && <LlmBudgetForm team={b.team} calls={b.daily_calls} />}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {capacity && capSnap && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Hub capacity</CardTitle>
            <CardDescription>
              What the LLM hub said at the worker&apos;s last check ({formatDateTime(capacity.fetched_at)}, for the hub&apos;s day{" "}
              {formatDay(String(capacity.day))}). Drafting and other background work is sized to it and waits a run when its route is failing;
              tutor and help desk calls never wait. Plan: <code>docs/automation/agents-24x7.md</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y text-sm">
            {capSnap.app && (
              <div className="flex flex-wrap items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <span>App calls left today</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {capSnap.app.left} of {capSnap.app.limit} ({capSnap.app.used} used)
                </span>
              </div>
            )}
            {capSnap.background && (
              <div className="flex flex-wrap items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <span>Background work may still use</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {capSnap.background.left} calls (stops at {capSnap.background.stops_at})
                  {typeof capSnap.bulk_left === "number" ? ` · drafting room ${capSnap.bulk_left}` : ""}
                </span>
              </div>
            )}
            <div className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
              <span>Providers near their free limit</span>
              {capNear.length === 0 ? (
                <span className="text-xs text-muted-foreground">
                  {capSnap.analytics_error ? "The hub could not read provider limits at that check." : "None."}
                </span>
              ) : (
                <ul className="flex flex-col gap-1">
                  {capNear.map((p) => (
                    <li key={p.name} className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{p.name}</span>
                      <span className="tabular-nums">{p.used}</span>
                      {p.credit && <Badge variant="outline">Paid from a credit</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {(capSnap.warnings ?? []).length > 0 && (
              <div className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                <span className="flex items-center gap-2">
                  Hub warnings <Badge variant="destructive">{(capSnap.warnings ?? []).length}</Badge>
                </span>
                <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                  {(capSnap.warnings ?? []).map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daily digest</CardTitle>
          <CardDescription>
            {s.digest_enabled ? "On." : "Off."} {s.last_digest_on ? `Last sent ${formatDay(s.last_digest_on)}.` : "Not sent yet."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DigestSettingsForm settings={s} />
        </CardContent>
      </Card>

      {departments.map((d) => {
        const list = agents.filter((a) => a.department === d.key);
        if (list.length === 0) return null;
        return (
          <Card key={d.key}>
            <CardHeader>
              <CardTitle className="text-base">{DEPARTMENT_LABEL[d.key] ?? d.name}</CardTitle>
              <CardDescription>
                {d.mission} {d.built} of {d.agents} agents built
                {d.open_tasks > 0 ? ` · ${d.open_tasks} task(s) in progress` : ""}
                {d.waiting > 0 ? ` · ${d.waiting} waiting for approval` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col divide-y">
              {list.map((a) => {
                const st = state(a, anyRun);
                const m = models.get(a.key);
                const p = persona(a.key);
                // An agent that reads people's own words may only use a private route (checked again in SQL and the worker).
                const choices = routeList.filter((r) => !m?.private_words || r.private);
                return (
                  <div key={a.key} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    {p && <AgentAvatar agent={a.key} className="size-12 sm:size-16" />}
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{p ? `${p.name} · ${a.name}` : a.name}</span>
                        <Badge variant="outline">AI agent</Badge>
                        <Badge variant={st.variant}>{st.label}</Badge>
                        {a.route && <span className="text-xs text-muted-foreground">model: {a.route}{m?.private_words ? " (private only)" : ""}</span>}
                      </div>
                      <p className="text-sm text-muted-foreground">{a.job}</p>
                      {p && <PersonaDetails p={p} />}
                      {a.built && (
                        <p className="text-xs text-muted-foreground">
                          {a.last_run_at ? `Last run ${formatDateTime(a.last_run_at)}` : "No runs yet"}
                          {a.last_ok_at ? ` · last good run ${formatDateTime(a.last_ok_at)}` : ""}
                          {` · ${a.runs_7d} ${a.runs_7d === 1 ? "run" : "runs"} in 7 days`}
                          {a.failed_7d > 0 ? `, ${a.failed_7d} failed` : ""}
                        </p>
                      )}
                      {a.last_error && <p className="text-xs text-destructive">Last error: {a.last_error}</p>}
                      {m?.waiting_on && a.enabled && (
                        <p className="text-xs text-destructive">
                          Waiting: {m.waiting_on}{m.waiting_since ? ` (since ${formatDateTime(m.waiting_since)})` : ""}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      {a.built && <AgentSwitch agentKey={a.key} enabled={a.enabled} stopped={!!a.stopped_at} />}
                      {sa?.is_me && a.route && choices.length > 1 && <AgentRouteForm agentKey={a.key} route={a.route} routes={choices} />}
                    </div>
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
                <li key={r.id} className="flex flex-wrap items-center gap-x-2">
                  <span className="tabular-nums text-muted-foreground">{formatDateTime(r.started_at)}</span>
                  <span className="flex items-center gap-1.5">
                    {persona(r.agent_key) && <AgentAvatar agent={r.agent_key} icon className="size-6" />}
                    {names.get(r.agent_key) ?? r.agent_key}
                  </span>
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
