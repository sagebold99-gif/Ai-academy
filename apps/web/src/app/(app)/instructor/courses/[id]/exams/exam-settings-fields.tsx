import { Field, IsoDateTimeInput, TzField } from "@/components/form-shell";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";

export const SHOW_LABEL = {
  after_submit: "Right after they submit",
  after_close: "After the exam closes",
  never: "Never (score only)",
} as const;

export type ExamDefaults = {
  title?: string;
  instructions_md?: string | null;
  duration_minutes?: number;
  pass_pct?: number;
  max_attempts?: number;
  questions_per_attempt?: number | null;
  shuffle_questions?: boolean;
  shuffle_options?: boolean;
  show_answers?: string;
  opens_at?: string | null;
  closes_at?: string | null;
};

/** Shared fields of the create and edit exam forms (rendered inside a FormShell). */
export function ExamSettingsFields({ d = {}, prefix = "" }: { d?: ExamDefaults; prefix?: string }) {
  const id = (n: string) => `${prefix}${n}`;
  return (
    <>
      <TzField />
      <Field name="title" id={id("title")} label="Title" className="sm:col-span-2">
        <Input id={id("title")} name="title" required minLength={3} maxLength={160} defaultValue={d.title} placeholder="Module 1 test: prompt engineering" />
      </Field>
      <Field name="instructions_md" id={id("instructions_md")} label="Instructions" hint="Shown before the learner starts. Markdown is supported." className="sm:col-span-2">
        <Textarea id={id("instructions_md")} name="instructions_md" maxLength={20000} className="min-h-24" defaultValue={d.instructions_md ?? ""} />
      </Field>
      <Field name="duration_minutes" id={id("duration_minutes")} label="Time limit (minutes)">
        <Input id={id("duration_minutes")} name="duration_minutes" type="number" min={1} max={600} required defaultValue={d.duration_minutes ?? 30} />
      </Field>
      <Field name="pass_pct" id={id("pass_pct")} label="Pass mark (%)">
        <Input id={id("pass_pct")} name="pass_pct" type="number" min={0} max={100} required defaultValue={d.pass_pct ?? 60} />
      </Field>
      <Field name="max_attempts" id={id("max_attempts")} label="Attempts allowed">
        <Input id={id("max_attempts")} name="max_attempts" type="number" min={1} max={20} required defaultValue={d.max_attempts ?? 1} />
      </Field>
      <Field name="questions_per_attempt" id={id("questions_per_attempt")} label="Questions per attempt" hint="Leave empty to use every question. A smaller number draws a random set.">
        <Input id={id("questions_per_attempt")} name="questions_per_attempt" type="number" min={1} max={200} defaultValue={d.questions_per_attempt ?? ""} />
      </Field>
      <Field name="opens_at" id={id("opens_at")} label="Opens (your local time, optional)">
        <IsoDateTimeInput id={id("opens_at")} name="opens_at" iso={d.opens_at ?? null} />
      </Field>
      <Field name="closes_at" id={id("closes_at")} label="Closes (your local time, optional)" hint="Attempts end at this time even if minutes are left.">
        <IsoDateTimeInput id={id("closes_at")} name="closes_at" iso={d.closes_at ?? null} />
      </Field>
      <Field name="show_answers" id={id("show_answers")} label="Show correct answers">
        <NativeSelect id={id("show_answers")} name="show_answers" defaultValue={d.show_answers ?? "after_submit"}>
          {(Object.keys(SHOW_LABEL) as (keyof typeof SHOW_LABEL)[]).map((k) => <option key={k} value={k}>{SHOW_LABEL[k]}</option>)}
        </NativeSelect>
      </Field>
      <div className="flex flex-col justify-end gap-2 text-sm">
        <input type="hidden" name="shuffle_questions" value="false" />
        <label className="flex items-center gap-2">
          <input type="checkbox" name="shuffle_questions" value="true" defaultChecked={d.shuffle_questions ?? true} /> Shuffle question order
        </label>
        <input type="hidden" name="shuffle_options" value="false" />
        <label className="flex items-center gap-2">
          <input type="checkbox" name="shuffle_options" value="true" defaultChecked={d.shuffle_options ?? true} /> Shuffle answer options
        </label>
      </div>
    </>
  );
}
