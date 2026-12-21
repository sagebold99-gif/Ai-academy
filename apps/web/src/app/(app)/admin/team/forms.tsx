"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { idleState, type ActionState } from "@/lib/action-state";
import type { OpsSettings } from "@/lib/database.types";
import { claimSuperadmin, saveOpsSettings, setAgent } from "./actions";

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
