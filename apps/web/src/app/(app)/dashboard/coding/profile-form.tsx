"use client";
import { useActionState, useEffect, useRef, startTransition } from "react";
import { RefreshCw } from "lucide-react";
import { FormStatus } from "@/components/form-status";
import { SubmitButton } from "@/components/submit-button";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { idleState } from "@/lib/action-state";
import type { CodingProfile } from "@/lib/database.types";
import { useActionForm } from "@/lib/use-action-form";
import { saveCodingProfile, updateTotals } from "./actions";

const FIELDS = [
  { name: "codeforces", label: "Codeforces", hint: "Totals update by themselves" },
  { name: "codewars", label: "Codewars", hint: "Totals update by themselves" },
  { name: "hackerrank", label: "HackerRank", hint: "Shown as a link" },
  { name: "leetcode", label: "LeetCode", hint: "Shown as a link" },
] as const;

export function CodingProfileForm({ profile }: { profile: CodingProfile }) {
  const [state, formAction, ref] = useActionForm(saveCodingProfile);
  const fe = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form ref={ref} action={formAction} className="grid gap-5 sm:grid-cols-2">
      {FIELDS.map((f) => (
        <div key={f.name} className="flex flex-col gap-2">
          <Label htmlFor={f.name}>{f.label} username</Label>
          <Input id={f.name} name={f.name} defaultValue={profile[f.name] ?? ""} maxLength={300} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={!!fe?.[f.name]} />
          {fe?.[f.name] ? <FieldError errors={fe[f.name]} /> : <p className="text-xs text-muted-foreground">{f.hint}</p>}
        </div>
      ))}
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="certificates">HackerRank certificate links</Label>
        <Textarea id="certificates" name="certificates" defaultValue={profile.certificates.join("\n")} maxLength={2000} spellCheck={false}
          placeholder="https://www.hackerrank.com/certificates/…" aria-invalid={!!fe?.certificates} />
        {fe?.certificates ? <FieldError errors={fe.certificates} /> : <p className="text-xs text-muted-foreground">One link per line, up to 10.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <SubmitButton pendingText="Saving…">Save</SubmitButton>
        <FormStatus state={state} />
      </div>
    </form>
  );
}

/** Reads the sites again: by itself when the totals are a day old, or when the learner asks. */
export function UpdateTotals({ stale }: { stale: boolean }) {
  const [state, run] = useActionState(updateTotals, idleState);
  const started = useRef(false);
  useEffect(() => {
    if (!stale || started.current) return;
    started.current = true;
    startTransition(() => run(new FormData()));
  }, [stale, run]);
  return (
    <form action={run} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="force" value="true" />
      <SubmitButton variant="outline" size="sm" pendingText="Reading…"><RefreshCw /> Update now</SubmitButton>
      {state.status === "error" && <p role="alert" className="text-sm text-destructive">{state.message}</p>}
    </form>
  );
}
