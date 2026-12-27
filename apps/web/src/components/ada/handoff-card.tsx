"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { LifeBuoy, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { idleState, type ActionState } from "@/lib/action-state";
import type { AdaHandoff } from "@/lib/ada/types";
import { submitHelp } from "@/app/(app)/dashboard/help/actions";

const field = "w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";

/**
 * A help request Ada drafted from the person's own words. Nothing is sent until they press Send: Ada never sends it.
 * It goes through the same help_submit as the Help page, so the agent team's help desk picks it up. Routine replies go
 * out by themselves only while the superadmin has that on (Admin > Approvals); the rest wait for a person.
 */
export function HandoffCard({ draft, onLink }: { draft: AdaHandoff; onLink?: () => void }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(
    (prev: ActionState, fd: FormData) => submitHelp(prev, fd),
    idleState,
  );

  if (state.status === "ok") {
    return (
      <div role="status" className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
        Sent to the help desk. The answer comes on{" "}
        <Link href="/dashboard/help" onClick={onLink} className="font-medium underline">Help</Link> and by email. A person
        handles payments, results, accounts and anything our AI help desk can&apos;t settle.
      </div>
    );
  }

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} className="h-auto self-start gap-1.5 rounded-full py-1.5 text-xs">
        <LifeBuoy className="size-3.5" /> Send this to the help desk
      </Button>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3">
      <p className="text-xs font-medium">Check your help request, then send it</p>
      <label className="sr-only" htmlFor="ada-handoff-subject">Subject</label>
      <input id="ada-handoff-subject" name="subject" defaultValue={draft.subject} required minLength={3} maxLength={120} className={field} />
      <label className="sr-only" htmlFor="ada-handoff-body">Message</label>
      <textarea id="ada-handoff-body" name="body" defaultValue={draft.body} required minLength={10} maxLength={2000} rows={4} className={`${field} resize-none`} />
      <p className="text-[11px] text-muted-foreground">Never include passwords, sign-in codes or card details. Up to 5 requests a day.</p>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending} className="gap-1.5 text-xs">
          <Send className="size-3.5" /> {pending ? "Sending…" : "Send"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)} className="text-xs">Not now</Button>
      </div>
      {state.status === "error" && <p role="alert" className="text-xs text-destructive">{state.message}</p>}
    </form>
  );
}
