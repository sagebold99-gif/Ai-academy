"use client";
import { useState } from "react";
import { FormStatus } from "@/components/form-status";
import { FormShell } from "@/components/form-shell";
import { SubmitButton } from "@/components/submit-button";
import { FieldError } from "@/components/ui/input";
import type { SkillCheckOpen } from "@/lib/database.types";
import { useActionForm } from "@/lib/use-action-form";
import { cn } from "@/lib/utils";
import { startCheck, submitCheck } from "./actions";

export function ConsentForm() {
  const box = "mt-0.5 size-4 shrink-0 accent-primary";
  return (
    <FormShell action={startCheck} submitLabel="Start the check" pendingText="Starting…">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="consent" value="yes" required className={box} />
        <span>I agree that Ship AI Academy stores my answers and result to choose my practice, as described above.</span>
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="adult" value="yes" required className={box} />
        <span>I am 18 or over.</span>
      </label>
    </FormShell>
  );
}

type Pick = { best?: string; worst?: string };

/** One situation per card; each reply can be the best or the worst, never both. */
export function CheckForm({ check }: { check: SkillCheckOpen }) {
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [state, formAction, ref] = useActionForm(submitCheck);
  const set = (id: string, kind: "best" | "worst", option: string) =>
    setPicks((all) => {
      const next = { ...all[id], [kind]: option };
      const other = kind === "best" ? "worst" : "best";
      if (next[other] === option) next[other] = undefined;
      return { ...all, [id]: next };
    });
  const done = check.situations.filter((s) => picks[s.id]?.best && picks[s.id]?.worst);
  const left = check.situations.length - done.length;
  const answers = JSON.stringify(done.map((s) => ({ id: s.id, ...picks[s.id] })));

  return (
    <form ref={ref} action={formAction} className="flex flex-col gap-6">
      <input type="hidden" name="checkId" value={check.id} />
      <input type="hidden" name="answers" value={answers} />
      <ol className="flex flex-col gap-6">
        {check.situations.map((s, n) => (
          <li key={s.id}>
            <fieldset className="rounded-2xl border border-border p-4 sm:p-6">
              <legend className="px-2 text-xs font-medium text-muted-foreground">Situation {n + 1} of {check.situations.length}</legend>
              <p id={`${s.id}-q`} className="mb-4 leading-relaxed">{s.body}</p>
              <div className="grid grid-cols-[1fr_3rem_3rem] items-center gap-x-2 text-sm sm:grid-cols-[1fr_4rem_4rem]">
                <span />
                <span aria-hidden className="text-center text-xs font-medium text-success">Best</span>
                <span aria-hidden className="text-center text-xs font-medium text-destructive">Worst</span>
                {s.options.map((o) => (
                  <div key={o.id} className="col-span-3 grid grid-cols-subgrid items-center border-t border-border py-3">
                    <span>{o.text}</span>
                    {(["best", "worst"] as const).map((kind) => (
                      <label key={kind} className="grid cursor-pointer place-items-center py-2">
                        <input type="radio" name={`${s.id}-${kind}`} value={o.id} checked={picks[s.id]?.[kind] === o.id}
                          onChange={() => set(s.id, kind, o.id)} aria-label={`${kind === "best" ? "Best" : "Worst"} reply: ${o.text}`}
                          className={cn("size-5", kind === "best" ? "accent-success" : "accent-destructive")} />
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton {...(left > 0 ? { disabled: true } : {})} pendingText="Saving…">See my result</SubmitButton>
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {left > 0 ? `${left} ${left === 1 ? "situation needs" : "situations need"} a best and a worst reply.` : "All answered."}
        </p>
      </div>
      <FormStatus state={state} />
      {state.status === "error" && <FieldError errors={state.fieldErrors?.answers} />}
    </form>
  );
}
