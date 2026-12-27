"use client";
import Link from "next/link";
import { useState } from "react";
import { LifeBuoy, Send } from "lucide-react";
import { kindOf } from "@/lib/ada/ticket-kind";
import type { AdaHandoff, AdaTicketDraft, AdaTurn } from "@/lib/ada/types";
import { raiseTicket } from "@/app/(app)/dashboard/help/actions";
import { TicketFields } from "@/components/ticket-fields";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { useActionForm } from "@/lib/use-action-form";

/** Asks the server for the draft. Any failure falls back to the person's own words, so a ticket can always be raised. */
async function writeDraft(handoff: AdaHandoff, turns: AdaTurn[], page: string): Promise<AdaTicketDraft> {
  try {
    const res = await fetch("/api/ada/ticket", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turns, page }) });
    if (res.ok) return (await res.json()) as AdaTicketDraft;
  } catch { /* offline or blocked */ }
  return { kind: kindOf(handoff.body), subject: handoff.subject, summary: handoff.body, details: {}, said: null, courses: [], by: "rules" };
}

/**
 * Shown when Ada couldn't settle something (docs/ticket-handover.md): she asks whether to raise a ticket, writes the
 * summary, and asks for the details a person will need. Nothing is sent until the person presses Send. When Ada had
 * tried, the ticket goes to a person; otherwise the help desk's agents look at it first.
 */
export function HandoffCard({ handoff, turns, checked, onLink }: { handoff: AdaHandoff; turns: AdaTurn[]; checked: string[]; onLink?: () => void }) {
  const [step, setStep] = useState<"ask" | "writing" | "check" | "no">("ask");
  const [draft, setDraft] = useState<AdaTicketDraft | null>(null);
  const [page, setPage] = useState("");

  const yes = async () => {
    const at = window.location.pathname.slice(0, 200);
    setPage(at);
    setStep("writing");
    setDraft(await writeDraft(handoff, turns, at));
    setStep("check");
  };

  if (step === "check" && draft) return <TicketForm draft={draft} tried={handoff.tried === true} checked={checked} page={page} onLink={onLink} />;
  if (step === "no") {
    return (
      <button type="button" onClick={() => setStep("ask")} className="self-start text-[11px] text-muted-foreground underline">
        Raise a ticket after all
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
      <p className="text-xs font-medium">Would you like to raise a ticket?</p>
      <p className="text-[11px] leading-snug text-muted-foreground">
        {handoff.tried ? "A person on our team answers it." : "Our help desk answers it, and a person takes over when needed."} I&apos;ll write the summary, and you check it before it goes.
      </p>
      {step === "writing" ? (
        <p role="status" className="text-xs text-muted-foreground">Writing your ticket…</p>
      ) : (
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" onClick={() => void yes()} className="gap-1.5 text-xs"><LifeBuoy className="size-3.5" /> Yes, raise a ticket</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setStep("no")} className="text-xs">No, thanks</Button>
        </div>
      )}
    </div>
  );
}

function TicketForm({ draft, tried, checked, page, onLink }: { draft: AdaTicketDraft; tried: boolean; checked: string[]; page: string; onLink?: () => void }) {
  const [state, action, ref, pending] = useActionForm(raiseTicket);
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  if (state.status === "ok") {
    return (
      <div role="status" className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
        Your ticket is with {tried ? "our team, and a person will answer it" : "the help desk"}. The answer comes on{" "}
        <Link href="/dashboard/help" onClick={onLink} className="font-medium underline">Help</Link> and by email.
      </div>
    );
  }
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3">
      <p className="text-xs font-medium">Check your ticket, add what&apos;s missing, then send it</p>
      <input type="hidden" name="from" value="ada" />
      <input type="hidden" name="tried" value={String(tried)} />
      <input type="hidden" name="page" value={page} />
      <input type="hidden" name="checked" value={checked.join(",")} />
      <input type="hidden" name="said" value={draft.said ?? ""} />
      <div className="flex flex-col gap-1">
        <Label htmlFor="ada-ticket-subject" className="text-xs">Subject</Label>
        <Input id="ada-ticket-subject" name="subject" defaultValue={draft.subject} required minLength={3} maxLength={120} className="h-8 px-2.5 text-xs" />
        <FieldError errors={errors?.subject} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="ada-ticket-body" className="text-xs">Summary</Label>
        <Textarea id="ada-ticket-body" name="body" defaultValue={draft.summary} required minLength={10} maxLength={2000} rows={5} className="px-2.5 text-xs" />
        <FieldError errors={errors?.body} />
      </div>
      <TicketFields kind={draft.kind} details={draft.details} courses={draft.courses} strict compact errors={errors} />
      <p className="text-[11px] text-muted-foreground">
        {draft.said ? "Your last message goes along as you wrote it. " : ""}Never include passwords, sign-in codes or card numbers. Up to 5 tickets a day.
      </p>
      <Button type="submit" size="sm" disabled={pending} className="gap-1.5 self-start text-xs">
        <Send className="size-3.5" /> {pending ? "Sending…" : "Send ticket"}
      </Button>
      {state.status === "error" && <p role="alert" className="text-xs text-destructive">{state.message}</p>}
    </form>
  );
}
