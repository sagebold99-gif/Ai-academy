"use client";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell } from "@/components/form-shell";
import { Input, NativeSelect } from "@/components/ui/input";
import { TIER_LABEL, type Batch, type BatchCandidate, type BatchOptions } from "@/lib/lms/batch-view";
import { STUDENT_FIELD } from "@/lib/validation/batches";
import { addStudents, deleteBatch, removeStudent, saveBatch } from "./actions";

/** One form for a new batch (no batch given) and for changing one. The course is fixed once the batch exists. */
export function BatchForm({ batch, options }: { batch?: Batch; options: BatchOptions }) {
  // Someone who lost the instructor role still shows as this batch's instructor until another person is picked.
  const known = !batch?.instructor_id || options.instructors.some((p) => p.id === batch.instructor_id);
  return (
    <FormShell action={saveBatch} submitLabel={batch ? "Save details" : "Create batch"} className="grid gap-5 sm:grid-cols-2">
      {batch && <input type="hidden" name="id" value={batch.id} />}
      {!batch && (
        <Field name="courseId" label="Course" className="sm:col-span-2">
          <NativeSelect id="courseId" name="courseId" defaultValue="" required>
            <option value="" disabled>Pick a course</option>
            {options.courses.map((c) => <option key={c.id} value={c.id}>{c.title}{c.published ? "" : " (not published)"}</option>)}
          </NativeSelect>
        </Field>
      )}
      <Field name="name" label="Batch name" hint="Students see this name" className="sm:col-span-2">
        <Input id="name" name="name" defaultValue={batch?.name} minLength={2} maxLength={80} required placeholder="January weekend" />
      </Field>
      <Field name="starts_on" label="First day"><Input id="starts_on" name="starts_on" type="date" defaultValue={batch?.starts_on} required /></Field>
      <Field name="ends_on" label="Last day" hint="Optional. Without one the batch keeps running">
        <Input id="ends_on" name="ends_on" type="date" defaultValue={batch?.ends_on ?? ""} />
      </Field>
      <Field name="timing" label="Class timing" hint="Optional. Shown to students as you write it">
        <Input id="timing" name="timing" defaultValue={batch?.timing ?? ""} maxLength={120} placeholder="Sat and Sun, 8 PM" />
      </Field>
      <Field name="seats" label="Seats" hint="Optional. Leave empty for no limit">
        <Input id="seats" name="seats" type="number" min={1} max={500} defaultValue={batch?.seats ?? ""} />
      </Field>
      <Field name="instructor_id" label="Instructor" hint="They see this batch's students and run its live classes" className="sm:col-span-2">
        <NativeSelect id="instructor_id" name="instructor_id" defaultValue={batch?.instructor_id ?? ""}>
          <option value="">Not decided yet</option>
          {!known && <option value={batch!.instructor_id!}>{batch!.instructor_name} (no longer an instructor)</option>}
          {options.instructors.map((p) => <option key={p.id} value={p.id}>{p.name === p.email ? p.email : `${p.name} (${p.email})`}</option>)}
        </NativeSelect>
      </Field>
    </FormShell>
  );
}

export function AddStudentsForm({ batchId, candidates }: { batchId: string; candidates: BatchCandidate[] }) {
  return (
    <FormShell action={addStudents} submitLabel="Add to this batch" pendingText="Adding…" resetOnOk>
      <input type="hidden" name="batchId" value={batchId} />
      <Field name="students" id="students" label="Pick students">
        <ul id="students" aria-label="Students to add" className="max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border">
          {candidates.map((c) => (
            <li key={c.user_id}>
              <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm hover:bg-accent">
                <input type="checkbox" name={`${STUDENT_FIELD}${c.user_id}`} className="mt-1" />
                <span className="min-w-0">
                  <span className="block font-medium break-words">{c.name || c.email}</span>
                  <span className="block text-xs text-muted-foreground break-words">
                    {c.name ? `${c.email} · ` : ""}{TIER_LABEL[c.tier]}{c.batch_name ? ` · moves here from ${c.batch_name}` : ""}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Field>
    </FormShell>
  );
}

export function RemoveStudentButton({ batchId, userId, name }: { batchId: string; userId: string; name: string }) {
  return (
    <ActionButton action={removeStudent} fields={{ batchId, userId }} variant="outline" size="sm" pendingText="Taking out…"
      confirm={`Take ${name} out of this batch? They keep the course and their progress, but lose this batch's live classes and recordings.`}>
      Take out<span className="sr-only"> {name}</span>
    </ActionButton>
  );
}

export function DeleteBatchButton({ id, name }: { id: string; name: string }) {
  return (
    <ActionButton action={deleteBatch} fields={{ id }} variant="outline" size="sm" pendingText="Deleting…"
      confirm={`Delete ${name}? Its students keep the course and their progress.`}>
      Delete batch
    </ActionButton>
  );
}
