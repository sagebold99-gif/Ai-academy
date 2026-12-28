import Link from "next/link";
import { DEPARTMENT_LABEL, TASK_TYPE_LABEL } from "@academy/shared/agents";
import { AGENT_SETUP } from "@academy/shared/agent-setup";
import { persona, type PersonaKey } from "@academy/shared/personas";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MetaCard, MetaList, type Meta } from "@/components/ui/meta-card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { Activity, ActivityAgent, Trace, TraceStep } from "@/lib/database.types";
import {
  byKind, lookedAt, partyName, PERIODS, quietText, scopeName, span, splitAgents, stepFacts, stepFindings, stepResult, stuckText, tracePath,
  traceState, traceTitle, verdicts, verdictText, type Verdict,
} from "@/lib/ops/activity-view";
import { cn, formatDateTime, formatNumber } from "@/lib/utils";

/** Rows of the hand-off table shown at once; the rest open below it. */
const FLOW_ROWS = 10;

const href = (days: number, agent: string | null) => `/admin/activity?days=${days}${agent ? `&agent=${agent}#work` : ""}`;

function Party({ id, isOwner }: { id: string; isOwner: boolean }) {
  return (
    <span className="flex items-center gap-2">
      {persona(id) && <AgentAvatar agent={id} icon className="size-6" />}
      {partyName(id, isOwner)}
    </span>
  );
}

function FlowRows({ rows, most, isOwner }: { rows: Activity["flow"]; most: number; isOwner: boolean }) {
  return rows.map((f) => (
    <TR key={`${f.giver}>${f.taker}`}>
      <TD><Party id={f.giver} isOwner={isOwner} /></TD>
      <TD><Party id={f.taker} isOwner={isOwner} /></TD>
      <TD>
        <span className="flex items-center gap-2">
          <span className="w-8 text-right tabular-nums">{formatNumber(f.n)}</span>
          <span aria-hidden className="h-2 rounded-r-[4px] bg-primary/70" style={{ width: `${Math.max(4, Math.round((f.n / most) * 96))}px` }} />
        </span>
      </TD>
      <TD className="whitespace-nowrap text-muted-foreground">{span(f.wait_s) ?? "none started yet"}</TD>
      <TD className="tabular-nums">{f.waiting > 0 ? formatNumber(f.waiting) : ""}</TD>
    </TR>
  ));
}

const FlowHead = () => (
  <THead><tr><TH>From</TH><TH>To</TH><TH>Times</TH><TH>Usual wait</TH><TH>Waiting now</TH></tr></THead>
);

function Setup({ a }: { a: ActivityAgent }) {
  const p = persona(a.key);
  const setup = AGENT_SETUP[a.key as PersonaKey] as (typeof AGENT_SETUP)[PersonaKey] | undefined;
  if (!p || !setup) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer select-none text-muted-foreground">How {p.name} works</summary>
      <dl className="mt-2 flex flex-col gap-2 [&_dt]:text-xs [&_dt]:text-muted-foreground">
        <div>
          <dt>Decides by</dt>
          <dd>{setup.thinks === "model" ? "A language model, with the persona in front of every prompt" : "Fixed rules. The persona is only for you to read; no prompt uses it"}</dd>
        </div>
        <div><dt>Can look at</dt><dd>{setup.uses.join(", ")}</dd></div>
        {a.reads.length > 0 && <div><dt>Reads from memory</dt><dd>{a.reads.map(scopeName).join(", ")}</dd></div>}
        <div><dt>Hands on</dt><dd>{p.handoffs.join(" ")}</dd></div>
      </dl>
    </details>
  );
}

function AgentCard({ a, verdict, days }: { a: ActivityAgent; verdict: Verdict | undefined; days: number }) {
  const w = a.work!;
  const c = a.checked;
  const said = verdictText(verdict);
  const meta: Meta[] = [
    { label: "Tasks done", value: formatNumber(w.done) },
    ...(w.open ? [{ label: "In progress", value: formatNumber(w.open) }] : []),
    ...(w.failed ? [{ label: "Failed", value: <span className="text-destructive">{formatNumber(w.failed)}</span> }] : []),
    ...(w.done ? [{ label: "Done without a retry", value: `${w.first_try} of ${w.done}` }] : []),
    ...(span(w.work_s) ? [{ label: "Usual time on a task", value: span(w.work_s) }] : []),
    ...(c ? [{ label: "Passed Vera's check", value: `${c.passed} of ${c.passed + c.sent_back}` }] : []),
    ...(w.skipped ? [{ label: "Skipped, nothing to do", value: formatNumber(w.skipped) }] : []),
  ];
  return (
    <MetaCard title={persona(a.key)?.name ?? a.name} icon={<AgentAvatar agent={a.key} icon className="size-9" />} meta={meta}
      badge={<Badge variant={a.stopped_at ? "destructive" : a.on ? "default" : "secondary"}>{a.stopped_at ? "stopped" : a.on ? "on" : "off"}</Badge>}
      actions={<Link href={href(days, a.key)} className="text-sm underline underline-offset-4">Its work</Link>}>
      <p className="-mt-2 text-sm text-muted-foreground">{a.name}, AI agent · {DEPARTMENT_LABEL[a.department]}</p>
      {said && <p className="text-sm">Decisions on its work: {said}.</p>}
      <Setup a={a} />
    </MetaCard>
  );
}

function Step({ s, isOwner }: { s: TraceStep; isOwner: boolean }) {
  const p = s.agent ? persona(s.agent) : null;
  const looked = lookedAt(s.result.tools);
  const findings = stepFindings(s);
  const bad = s.state === "failed" || findings.length > 0;
  return (
    <li className="group relative flex gap-3 pb-4 last:pb-0">
      <span aria-hidden className="absolute bottom-0 left-4 top-9 w-px bg-border group-last:hidden" />
      {p ? <AgentAvatar agent={p.key} icon className="size-8" /> : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{isOwner ? "You" : "SA"}</span>}
      <div className="flex min-w-0 flex-col gap-0.5">
        <p>
          <span className="font-medium">{p?.name ?? (isOwner ? "You" : "The superadmin")}</span>{" "}
          <span className="text-muted-foreground">{TASK_TYPE_LABEL[s.type] ?? s.type}</span>
        </p>
        <p className={cn(bad && "text-destructive")}>{stepResult(s, isOwner)}.</p>
        {findings.length > 0 && <ul className="list-disc pl-5">{findings.map((f) => <li key={f}>{f}</li>)}</ul>}
        {looked && <p>Looked at {looked}.</p>}
        {s.memory.length > 0 && <p>Left a note in memory: {s.memory.join(", ")}.</p>}
        {s.errors.map((e, i) => <p key={i} className="text-destructive">Try {i + 1} failed: {e}</p>)}
        <p className="text-xs text-muted-foreground">{stepFacts(s).join(" · ")}</p>
      </div>
    </li>
  );
}

function Work({ t, isOwner }: { t: Trace; isOwner: boolean }) {
  const st = traceState(t, isOwner);
  return (
    <details className="py-3 first:pt-0 last:pb-0">
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">{traceTitle(t)}</span>
        <Badge variant={st.tone}>{st.label}</Badge>
        <span className="w-full text-xs text-muted-foreground">
          {formatDateTime(t.last_at)} · {t.steps.length} {t.steps.length === 1 ? "step" : "steps"}: {tracePath(t, isOwner)}
        </span>
      </summary>
      <ol className="mt-4">{t.steps.map((s) => <Step key={s.id} s={s} isOwner={isOwner} />)}</ol>
    </details>
  );
}

export function ActivityHeading() {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Agent activity</h1>
      <p className="mt-1 text-muted-foreground">
        Who hands work to whom, where it waits, and what each agent did with it. It never shows what a person wrote or what a reply says.
      </p>
    </div>
  );
}

/** The whole page from its two answers, so it can be drawn from made-up numbers in a test. */
export function ActivityView({ a, traces, days, agent, isOwner }: { a: Activity; traces: Trace[]; days: number; agent: string | null; isOwner: boolean }) {
  const { busy, quiet } = splitAgents(a.agents);
  const said = verdicts(a.decided);
  const kinds = byKind(a.decided);
  const most = Math.max(1, ...a.flow.map((f) => f.n));
  const stopped = a.agents.filter((x) => x.stopped_at);
  const thinkers = a.agents.filter((x) => AGENT_SETUP[x.key as PersonaKey]?.thinks === "model");
  // A stopped agent has its own line below, with how much waits for it.
  const stuck = a.stuck.filter((s) => s.reason !== "agent_stopped");
  const waitsFor = (key: string) => a.stuck.filter((s) => s.reason === "agent_stopped" && s.agent === key).length;
  return (
    <>
      <ActivityHeading />
      <nav aria-label="Period" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">The last</span>
        {PERIODS.map((p) => (
          <Link key={p.days} href={`/admin/activity?days=${p.days}${agent ? `&agent=${agent}` : ""}`} aria-current={p.days === days ? "page" : undefined}
            className={cn("rounded-full border border-border px-3 py-1 hover:bg-accent", p.days === days && "border-transparent bg-primary/10 font-medium text-primary")}>
            {p.label}
          </Link>
        ))}
      </nav>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Needs a look now</CardTitle>
          <CardDescription>Work that can&apos;t go on by itself, whenever it started.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {stuck.length === 0 && stopped.length === 0 && <p>Nothing is stuck.</p>}
          <ul className="flex flex-col divide-y divide-border">
            {stopped.map((x) => (
              <li key={x.key} className="py-2 first:pt-0 last:pb-0">
                <span className="font-medium">{partyName(x.key, isOwner)} ({x.name}) is stopped</span> since {formatDateTime(x.stopped_at!)}, after failing 3 runs in a row.{" "}
                {waitsFor(x.key) > 0 ? `${waitsFor(x.key)} ${waitsFor(x.key) === 1 ? "task waits" : "tasks wait"}` : "New work waits"} until it is switched on at <Link href="/admin/team" className="underline underline-offset-4">Agent team</Link>.
              </li>
            ))}
            {stuck.map((s) => (
              <li key={s.id} className="py-2 first:pt-0 last:pb-0">
                {stuckText(s)} <span className="text-muted-foreground">Since {formatDateTime(s.since)}.</span>
                {s.detail && <span className="block text-xs text-destructive">{s.detail}</span>}
                {s.reason === "failed" && <Link href="/admin/approvals" className="text-xs underline underline-offset-4">Open Approvals</Link>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">In short</CardTitle></CardHeader>
        <CardContent>
          <MetaList items={[
            { label: "Pieces of work started", value: formatNumber(a.totals.started) },
            { label: "From people writing in", value: formatNumber(a.totals.from_people) },
            { label: "Handed from agent to agent", value: formatNumber(a.totals.handed_on) },
            { label: isOwner ? "Handed to you" : "Handed to the superadmin", value: formatNumber(a.totals.to_owner) },
            ...(span(a.totals.owner_wait_s) ? [{ label: isOwner ? "Your usual time to decide" : "Usual time to a decision", value: span(a.totals.owner_wait_s) }] : []),
            { label: isOwner ? "Finished without you" : "Finished without a person", value: formatNumber(a.totals.alone) },
          ]} />
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Who hands work to whom</h2>
        <p className="text-sm text-muted-foreground">The usual wait is the middle one, from the hand-off until the next one starts on it.</p>
        {a.flow.length === 0 && <p className="text-sm">No work was handed over in this time.</p>}
        {a.flow.length > 0 && <Table><FlowHead /><TBody><FlowRows rows={a.flow.slice(0, FLOW_ROWS)} most={most} isOwner={isOwner} /></TBody></Table>}
        {a.flow.length > FLOW_ROWS && (
          <details className="text-sm">
            <summary className="cursor-pointer">The other {a.flow.length - FLOW_ROWS}</summary>
            <div className="mt-3"><Table><FlowHead /><TBody><FlowRows rows={a.flow.slice(FLOW_ROWS)} most={most} isOwner={isOwner} /></TBody></Table></div>
          </details>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">What reaches {isOwner ? "you" : "the superadmin"}, by kind</h2>
        <p className="text-sm text-muted-foreground">
          A kind that is nearly always approved as written can go to the agents on{" "}
          <Link href="/admin/approvals/handed-over" className="underline underline-offset-4">Handed over</Link>.
        </p>
        {kinds.length === 0 ? <p className="text-sm">Nothing in this time.</p> : (
          <Table>
            <THead><tr><TH>Kind</TH><TH>Came</TH><TH>As written</TH><TH>Changed</TH><TH>Sent back</TH><TH>Rejected</TH><TH>Waiting</TH><TH>Finished by the agents</TH></tr></THead>
            <TBody>
              {kinds.map((k) => (
                <TR key={k.type}>
                  <TD>{TASK_TYPE_LABEL[k.type] ?? k.type}</TD>
                  {[k.came, k.asIs, k.edited, k.sentBack, k.rejected, k.waiting, k.handled].map((n, i) => <TD key={i} className="tabular-nums">{n ? formatNumber(n) : ""}</TD>)}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>

      {a.gaps && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What the agents could not do</CardTitle>
            <CardDescription>Help requests they had no tool or fact for, so a person had to answer. Arjun&apos;s morning report has the same list.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {a.gaps.kinds.length === 0 && <p>They answered every request they got in this time.</p>}
            {a.gaps.kinds.length > 0 && (
              <ul className="list-disc pl-5">
                {a.gaps.kinds.map((g) => (
                  <li key={g.kind}>
                    <span className="capitalize">{g.kind}</span>: {formatNumber(g.n)} {g.n === 1 ? "request" : "requests"}, the last {formatDateTime(g.last_at)}{g.waiting > 0 ? `, ${formatNumber(g.waiting)} waiting now` : ""}
                  </li>
                ))}
              </ul>
            )}
            {a.gaps.notes.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground">{isOwner ? "Your notes on them" : "The superadmin's notes on them"}</p>
                <ul className="list-disc pl-5">{a.gaps.notes.map((n) => <li key={n.at}>{n.note}</li>)}</ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <section id="work" className="flex scroll-mt-20 flex-col gap-3">
        <h2 className="text-lg font-semibold">Follow one piece of work{agent ? `: ${partyName(agent, isOwner)}` : ""}</h2>
        <p className="text-sm text-muted-foreground">
          The latest 20, each with every step it took.{" "}
          {agent ? <Link href={`/admin/activity?days=${days}#work`} className="underline underline-offset-4">Show everyone&apos;s</Link> : "Choose “Its work” on an agent's card to see only that agent's."}
        </p>
        <Card>
          <CardContent className="flex flex-col divide-y divide-border pt-5 text-sm">
            {traces.length === 0 && <p>Nothing in this time.</p>}
            {traces.map((t) => <Work key={t.root} t={t} isOwner={isOwner} />)}
          </CardContent>
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">What each agent did</h2>
        <p className="text-sm text-muted-foreground">
          {thinkers.length} of the {a.agents.length} agents ask a language model, and each prompt starts with that agent&apos;s persona. The other{" "}
          {a.agents.length - thinkers.length} follow fixed rules, so a persona changes nothing in their work.
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          {busy.map((x) => <AgentCard key={x.key} a={x} verdict={said.get(x.key)} days={days} />)}
        </div>
        {quiet.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">No tasks handed to them in this time</CardTitle>
              <CardDescription>The news, post and video agents work through their own lists on Content, so only their runs are counted here.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col divide-y divide-border text-sm">
                {quiet.map((x) => (
                  <li key={x.key} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <AgentAvatar agent={x.key} icon className="size-6" />
                      <span className="font-medium">{partyName(x.key, isOwner)}</span>
                      <span className="text-muted-foreground">{x.name}</span>
                      <span>{quietText(x)}</span>
                    </span>
                    <Setup a={x} />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </section>
    </>
  );
}
