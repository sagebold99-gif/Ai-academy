import type { Metadata } from "next";
import Link from "next/link";
import { OUTWARD_TASK_AUTHOR, SEND_BACK_TYPES, TASK_STATE_LABEL, TASK_TYPE_LABEL } from "@academy/shared/agents";
import { persona } from "@academy/shared/personas";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { AgentTask, HelpCheck, RoutineAnswers, Superadmin, WaitingItem } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { AgentDecideForm, DecideForm, RetryForm, RoutineAnswersForm, WaitingForm } from "./forms";

export const metadata: Metadata = { title: "Approvals" };

const text = (v: unknown, max = 4000) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 20) : []);
/** Readable parts of a step R4 task: [{label, text}], at most 8. */
const sections = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .filter((x): x is { label: unknown; text: unknown } => typeof x === "object" && x !== null)
    .map((x) => ({ label: text(x.label, 80), text: text(x.text, 3000) }))
    .filter((x) => x.label || x.text)
    .slice(0, 8);
const RISK: Record<string, "default" | "secondary" | "destructive"> = { low: "secondary", medium: "default", high: "destructive" };

export default async function ApprovalsPage() {
  await requireRole(["admin"], "/admin/approvals");
  const supabase = await createClient();
  const [waiting, failed, open, owner, desk, helpChecks, routineRow] = await Promise.all([
    supabase.rpc("ops_admin_tasks", { _view: "waiting", _limit: 50 }),
    supabase.rpc("ops_admin_tasks", { _view: "failed", _limit: 20 }),
    supabase.rpc("ops_admin_tasks", { _view: "open", _limit: 20 }),
    supabase.rpc("ops_superadmin"),
    supabase.rpc("ops_admin_waiting"),
    supabase.rpc("ops_admin_help_checks"),
    supabase.rpc("ops_admin_routine_answers"),
  ]);
  if (waiting.error || failed.error || open.error || owner.error) throw new Error("Failed to load approvals");
  const sa = ((owner.data ?? []) as Superadmin[])[0] ?? null;
  const canDecide = sa?.is_me === true;
  const tasks = (waiting.data ?? []) as AgentTask[];
  // Agent tasks have their own cards below. Not in the check above: until its migration is applied the page works without the list.
  const others = ((desk.data ?? []) as WaitingItem[]).filter((w) => w.kind !== "task");
  // Empty until migration 20261228000000 is applied.
  const checks = new Map(((helpChecks.data ?? []) as HelpCheck[]).map((c) => [c.task_id, c]));
  // Empty until migration 20270108000000 is applied.
  const routine = ((routineRow.data ?? []) as RoutineAnswers[])[0] ?? null;
  const failures = (failed.data ?? []) as AgentTask[];
  const working = (open.data ?? []) as AgentTask[];

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Approvals</h1>
        <p className="text-sm text-muted-foreground">
          Everything that waits for a yes is on this page. Only the superadmin can approve; approving carries it out at once, or at its planned time.
          Plan: <code>docs/automation/departments.md</code>.
        </p>
        {!canDecide && (
          <p className="mt-2 text-sm text-destructive">
            {sa ? `Only ${sa.full_name ?? sa.email} (the superadmin) can decide. You can look.` : "Nobody is the superadmin yet."}{" "}
            <Link href="/admin/team" className="underline">Agent team</Link> shows who it is.
          </p>
        )}
        <p className="mt-2 text-sm">
          <Link href="/admin/approvals/handed-over" className="underline underline-offset-4">Handed over</Link>: what the agents may finish by themselves, and what they finished.
        </p>
      </div>

      {routine && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">Routine help replies</CardTitle>
              <Badge variant={routine.is_on ? "default" : "secondary"}>{routine.is_on ? "sent by the agents" : "wait for you"}</Badge>
            </div>
            <CardDescription>
              {routine.is_on
                ? `Lesson and how-to questions are answered by the agent team once they pass every quality check. ${routine.sent_7d} sent in the last 7 days.`
                : "Every reply waits here for your yes. Turn this on to let the agent team answer lesson and how-to questions by themselves."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p>
              Always yours, on or off: money and refunds, changing marks or certificates, accounts and personal data, complaints and legal
              matters, safety, urgent requests, and anything the agents can&apos;t answer or that fails a check. Web resources found for a lesson
              follow the same switch.
            </p>
            {canDecide && <RoutineAnswersForm key={String(routine.is_on)} on={routine.is_on} />}
          </CardContent>
        </Card>
      )}

      {desk.error && (
        <p className="text-sm text-destructive">Posts, plans, drafts and reviews can&apos;t be listed here right now. They are still on their own pages, linked from the Inbox.</p>
      )}
      {tasks.length === 0 && others.length === 0 && (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">Nothing waits for your approval.</CardContent>
        </Card>
      )}
      {tasks.map((t) => {
        const brief = (t.input.owner_brief ?? {}) as Record<string, unknown>;
        const findings = list(t.input.findings);
        const check = checks.get(t.id);
        const author = persona(t.agent ?? OUTWARD_TASK_AUTHOR[t.type] ?? "");
        return (
          <Card key={t.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">{text(brief.title, 120) || TASK_TYPE_LABEL[t.type] || t.type}</CardTitle>
                <Badge variant={RISK[text(brief.risk)] ?? "secondary"}>{text(brief.risk) || "?"} risk</Badge>
                {t.input.urgent === true && <Badge variant="destructive">urgent</Badge>}
              </div>
              <CardDescription>
                {TASK_TYPE_LABEL[t.type] ?? t.type} · task {t.id} · waiting since {formatDateTime(t.created_at)}
              </CardDescription>
              {author && (
                <p className="flex items-center gap-2 text-sm">
                  <AgentAvatar agent={author.key} icon className="size-8" />
                  From {author.name}, AI agent ({author.role})
                </p>
              )}
            </CardHeader>
            {t.type !== "support.send" ? (
            <CardContent className="flex flex-col gap-4 text-sm">
              <p>{text(brief.summary, 600)}</p>
              {text(t.output?.waits, 300) && <p className="font-medium">Why it still comes to you: {text(t.output?.waits, 300)}</p>}
              {text(t.input.to, 120) && <p className="text-xs text-muted-foreground">Reaches: {text(t.input.to, 120)}</p>}
              {sections(t.input.sections).map((sec, i) => (
                <div key={i} className="rounded-md border p-3">
                  <p className="text-xs font-medium text-muted-foreground">{sec.label}</p>
                  <p className="mt-1 whitespace-pre-wrap">{sec.text}</p>
                </div>
              ))}
              {findings.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Checks that need a look</p>
                  <ul className="list-disc pl-5">{findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
                </div>
              )}
              {canDecide ? (
                <AgentDecideForm
                  taskId={t.id}
                  draft={typeof t.input.draft === "string" ? text(t.input.draft) : null}
                  draftLabel={text(t.input.draft_label, 60) || "Draft"}
                  canSendBack={SEND_BACK_TYPES.has(t.type)}
                  isReport={t.type === "owner.report"}
                  approveLabel={t.type === "support.open" ? "Send my answer" : undefined}
                />
              ) : (
                typeof t.input.draft === "string" && (
                  <div className="rounded-md border p-3">
                    <p className="text-xs font-medium text-muted-foreground">{text(t.input.draft_label, 60) || "Draft"}</p>
                    <p className="mt-1 whitespace-pre-wrap">{text(t.input.draft)}</p>
                  </div>
                )
              )}
            </CardContent>
            ) : (
            <CardContent className="flex flex-col gap-4 text-sm">
              <p>{text(brief.summary, 600)}</p>
              {check?.due_at ? (
                <p className="font-medium">Goes out by itself at {formatDateTime(check.due_at)}. Reject or change it to stop that; approve to send it now.</p>
              ) : check ? (
                <p className="text-xs text-muted-foreground">
                  {check.covered ? "Fully covered by your help notes." : "Always asks you."} {check.reason}
                </p>
              ) : null}
              <div className="rounded-md border p-3">
                <p className="text-xs font-medium text-muted-foreground">They wrote: {text(t.input.subject, 120)}</p>
                <p className="mt-1 whitespace-pre-wrap">{text(t.input.body, 2000)}</p>
              </div>
              {sections(t.input.sections).map((sec, i) => (
                <div key={i} className="rounded-md border p-3">
                  <p className="text-xs font-medium text-muted-foreground">{sec.label}</p>
                  <p className="mt-1 whitespace-pre-wrap">{sec.text}</p>
                </div>
              ))}
              {findings.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Quality gate findings</p>
                  <ul className="list-disc pl-5">{findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
                </div>
              )}
              {canDecide ? (
                <DecideForm taskId={t.id} reply={text(t.input.reply)} subject={text(t.input.subject, 120)} holding={t.input.confident === false} />
              ) : (
                <div className="rounded-md border p-3">
                  <p className="text-xs font-medium text-muted-foreground">Draft reply</p>
                  <p className="mt-1 whitespace-pre-wrap">{text(t.input.reply)}</p>
                </div>
              )}
            </CardContent>
            )}
          </Card>
        );
      })}

      {others.map((w) => (
        <Card key={`${w.kind}-${w.id}`}>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">{w.title}</CardTitle>
              {w.critical && <Badge variant="destructive">critical</Badge>}
            </div>
            <CardDescription>
              {w.label !== w.title ? `${w.label} · ` : ""}waiting since {formatDateTime(w.created_at)}
              {w.due_at ? ` · planned for ${formatDateTime(w.due_at)}, expires unposted after that` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {w.body && <p className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-md border p-3">{w.body}</p>}
            <div className="flex flex-wrap items-center gap-3">
              {canDecide && w.decidable && <WaitingForm key={w.stamp} kind={w.kind} id={w.id} stamp={w.stamp} canReject={w.can_reject} />}
              <Link href={/^\/[a-z0-9/_-]*$/i.test(w.href) ? w.href : "/admin"} className="underline">
                {w.decidable ? "Open to edit" : "Open to decide"}
              </Link>
            </div>
          </CardContent>
        </Card>
      ))}

      {failures.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Failed tasks</CardTitle>
            <CardDescription>Tasks whose agent ran out of attempts. Try again once the cause is fixed.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y text-sm">
            {failures.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <span className="flex flex-col">
                  <span>{TASK_TYPE_LABEL[t.type] ?? t.type} · task {t.id} · {t.attempts} attempts</span>
                  {t.error && <span className="text-xs text-destructive">{t.error}</span>}
                </span>
                {canDecide && <RetryForm taskId={t.id} />}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">In progress</CardTitle>
          <CardDescription>Tasks waiting for their agent or being worked on now.</CardDescription>
        </CardHeader>
        <CardContent>
          {working.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing in progress.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {working.map((t) => (
                <li key={t.id} className="flex flex-wrap gap-x-2">
                  <span className="tabular-nums text-muted-foreground">{formatDateTime(t.updated_at)}</span>
                  <span>{TASK_TYPE_LABEL[t.type] ?? t.type}</span>
                  <span className="text-muted-foreground">{TASK_STATE_LABEL[t.state]}{t.attempts > 1 ? `, attempt ${t.attempts}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
