"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { idleState, type ActionState } from "@/lib/action-state";
import type { OpsSettings } from "@/lib/database.types";
import { claimSuperadmin, connectPhone, disconnectPhone, saveOpsSettings, setAgent, setStop } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.status === "ok") return <p className="text-xs text-muted-foreground">{state.message}</p>;
  if (state.status === "error") return <p className="text-xs text-destructive">{state.message}</p>;
  return null;
}

/** Pause, resume, or turn back on an agent that stopped itself. */
export function AgentSwitch({ agentKey, enabled, stopped }: { agentKey: string; enabled: boolean; stopped: boolean }) {
  const [state, formAction] = useActionState(setAgent, idleState);
  const turnOn = !enabled || stopped;
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="key" value={agentKey} />
      <input type="hidden" name="enabled" value={turnOn ? "true" : "false"} />
      <SubmitButton size="sm" variant={turnOn ? "default" : "outline"} pendingText="…">
        {stopped ? "Turn back on" : enabled ? "Pause" : "Turn on"}
      </SubmitButton>
      <Status state={state} />
    </form>
  );
}

export function DigestSettingsForm({ settings }: { settings: OpsSettings }) {
  const [state, formAction] = useActionState(saveOpsSettings, idleState);
  return (
    <form action={formAction} className="flex flex-col gap-3 text-sm">
      <label className="flex items-start gap-2">
        <input type="checkbox" name="digestEnabled" defaultChecked={settings.digest_enabled} className="mt-1" />
        <span>
          Send me one email at about 8 AM with what waits in the inbox
          <span className="block text-xs text-muted-foreground">Every admin gets it. It needs the content worker set up (CONTENT_DATABASE_URL).</span>
        </span>
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" name="replaceReviewMail" defaultChecked={settings.digest_replaces_review_mail} className="mt-1" />
        <span>
          While the digest is on, skip the separate &ldquo;posts ready&rdquo; and &ldquo;videos ready&rdquo; emails
          <span className="block text-xs text-muted-foreground">So you get one email a day instead of three.</span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <SubmitButton size="sm" pendingText="Saving…">Save</SubmitButton>
        <Status state={state} />
      </div>
    </form>
  );
}

export function ClaimSuperadminForm() {
  const [state, formAction] = useActionState(claimSuperadmin, idleState);
  return (
    <form action={formAction} className="flex items-center gap-3">
      <SubmitButton size="sm" pendingText="…">Make me the superadmin</SubmitButton>
      <Status state={state} />
    </form>
  );
}

export function PhoneForm({ connected }: { connected: boolean }) {
  const [state, connect] = useActionState(connectPhone, idleState);
  const [off, disconnect] = useActionState(disconnectPhone, idleState);
  const url = state.status === "ok" ? (state.data as { url?: string } | undefined)?.url : undefined;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <form action={connect}>
          <SubmitButton size="sm" variant={connected ? "outline" : "default"} pendingText="…">{connected ? "Connect another phone" : "Connect my phone"}</SubmitButton>
        </form>
        {connected && (
          <form action={disconnect}>
            <SubmitButton size="sm" variant="outline" pendingText="…">Disconnect</SubmitButton>
          </form>
        )}
      </div>
      <Status state={state} />
      {url && <a href={url} target="_blank" rel="noreferrer" className="break-all underline">{url}</a>}
      <Status state={off} />
    </div>
  );
}

export function StopForm({ stopped }: { stopped: boolean }) {
  const [state, formAction] = useActionState(setStop, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="stop" value={stopped ? "false" : "true"} />
      <SubmitButton size="sm" variant={stopped ? "default" : "destructive"} pendingText="…">{stopped ? "Start again" : "Stop everything"}</SubmitButton>
      <Status state={state} />
    </form>
  );
}
