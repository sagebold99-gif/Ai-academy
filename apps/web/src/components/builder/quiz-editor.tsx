"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { useActionForm } from "@/lib/use-action-form";

type Option = { id: string; text: string };
export type EditorQuestion = { prompt: string; multi: boolean; options: Option[]; correct_option_ids: string[]; explanation: string; points?: number };

const newId = (taken: Set<string>) => {
  for (let i = 0; ; i++) {
    const id = i < 26 ? String.fromCharCode(97 + i) : `o${i}`;
    if (!taken.has(id)) return id;
  }
};
const blank = (withPoints: boolean): EditorQuestion => ({
  ...(withPoints ? { points: 1 } : {}),
  prompt: "",
  multi: false,
  options: [{ id: "a", text: "" }, { id: "b", text: "" }],
  correct_option_ids: [],
  explanation: "",
});

/**
 * Edits every question of a quiz lesson (or an exam) and saves them in one go;
 * the RPC replaces the set atomically.
 */
export function QuizEditor({
  lessonId,
  initial,
  action,
  idField = "lessonId",
  withPoints = false,
  maxQuestions = 50,
  saveLabel = "Save quiz",
}: {
  /** Id of the lesson or exam being edited. */
  lessonId: string;
  initial: EditorQuestion[];
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  /** Form field name for the id ("lessonId" or "examId"). */
  idField?: string;
  /** Show a points box on each question (exams). */
  withPoints?: boolean;
  maxQuestions?: number;
  saveLabel?: string;
}) {
  const [qs, setQs] = useState<EditorQuestion[]>(initial.length ? initial : [blank(withPoints)]);
  const [state, formAction, ref] = useActionForm(action);
  const update = (i: number, fn: (q: EditorQuestion) => EditorQuestion) => setQs((all) => all.map((q, j) => (j === i ? fn(q) : q)));

  return (
    <form ref={ref} action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name={idField} value={lessonId} />
      <input type="hidden" name="questions" value={JSON.stringify(qs)} />
      {qs.map((q, i) => (
        <fieldset key={i} className="flex flex-col gap-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-sm font-semibold">Question {i + 1}</legend>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove question ${i + 1}`}
              onClick={() => setQs((all) => all.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" />
            </Button>
          </div>
          {withPoints && (
            <label className="flex w-fit items-center gap-2 text-sm">
              Points
              <Input type="number" min={1} max={100} className="w-20" aria-label={`Points for question ${i + 1}`}
                value={q.points ?? 1}
                onChange={(e) => update(i, (x) => ({ ...x, points: Math.max(1, Math.min(100, Number(e.target.value) || 1)) }))} />
            </label>
          )}
          <Textarea aria-label="Question" value={q.prompt} maxLength={2000} className="min-h-16" placeholder="What does temperature control?"
            onChange={(e) => update(i, (x) => ({ ...x, prompt: e.target.value }))} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={q.multi}
              onChange={(e) => update(i, (x) => ({ ...x, multi: e.target.checked, correct_option_ids: e.target.checked ? x.correct_option_ids : x.correct_option_ids.slice(0, 1) }))} />
            More than one correct answer
          </label>
          <div className="flex flex-col gap-2">
            <Label>Options (tick the correct {q.multi ? "ones" : "one"})</Label>
            {q.options.map((o, oi) => (
              <div key={o.id} className="flex items-center gap-2">
                <input type={q.multi ? "checkbox" : "radio"} name={`correct-${i}`} aria-label={`Option ${oi + 1} is correct`}
                  checked={q.correct_option_ids.includes(o.id)}
                  onChange={(e) => update(i, (x) => ({
                    ...x,
                    correct_option_ids: x.multi
                      ? e.target.checked ? [...x.correct_option_ids, o.id] : x.correct_option_ids.filter((c) => c !== o.id)
                      : [o.id],
                  }))} />
                <Input aria-label={`Option ${oi + 1}`} value={o.text} maxLength={500}
                  onChange={(e) => update(i, (x) => ({ ...x, options: x.options.map((y) => (y.id === o.id ? { ...y, text: e.target.value } : y)) }))} />
                {q.options.length > 2 && (
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove option ${oi + 1}`}
                    onClick={() => update(i, (x) => ({ ...x, options: x.options.filter((y) => y.id !== o.id), correct_option_ids: x.correct_option_ids.filter((c) => c !== o.id) }))}>
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </div>
            ))}
            {q.options.length < 8 && (
              <Button type="button" variant="outline" size="sm" className="w-fit"
                onClick={() => update(i, (x) => ({ ...x, options: [...x.options, { id: newId(new Set(x.options.map((y) => y.id))), text: "" }] }))}>
                <Plus className="size-4" /> Add option
              </Button>
            )}
          </div>
          <Textarea aria-label="Explanation shown after answering" value={q.explanation} maxLength={2000} className="min-h-14"
            placeholder="Explanation shown after answering (optional)"
            onChange={(e) => update(i, (x) => ({ ...x, explanation: e.target.value }))} />
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {qs.length < maxQuestions && (
          <Button type="button" variant="outline" onClick={() => setQs((all) => [...all, blank(withPoints)])}>
            <Plus className="size-4" /> Add question
          </Button>
        )}
        <SubmitButton pendingText="Saving…">{saveLabel}</SubmitButton>
        <p aria-live="polite" className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {state.status === "error" ? (state.fieldErrors?.questions?.[0] ?? state.message) : state.status === "ok" ? state.message : ""}
        </p>
      </div>
    </form>
  );
}
