import type { Metadata } from "next";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell } from "@/components/form-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { getEditableCourse } from "@/lib/lms/builder";
import { LEVEL_LABEL } from "@/lib/lms/format";
import { ACCENTS, LEVELS } from "@/lib/validation/builder";
import { deleteCourse, updateCourseDetails } from "../../../actions";

export const metadata: Metadata = { title: "Course details · Instructor" };

export default async function CourseDetails({ params }: PageProps<"/instructor/courses/[id]/details">) {
  const { id } = await params;
  const c = await getEditableCourse(id);
  const canDelete = c.status !== "published" && !c.hasEnrollments;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="pt-5">
          <FormShell action={updateCourseDetails} submitLabel="Save details" className="grid gap-5 sm:grid-cols-2">
            <input type="hidden" name="courseId" value={c.id} />
            <Field name="title" label="Title"><Input id="title" name="title" defaultValue={c.title} required minLength={3} maxLength={120} /></Field>
            <Field name="slug" label="Web address" hint="Changing it breaks links people already shared">
              <Input id="slug" name="slug" defaultValue={c.slug} required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} />
            </Field>
            <Field name="subtitle" label="Subtitle" className="sm:col-span-2"><Input id="subtitle" name="subtitle" defaultValue={c.subtitle ?? ""} maxLength={200} /></Field>
            <Field name="description" label="Description" hint="Markdown is supported" className="sm:col-span-2">
              <Textarea id="description" name="description" defaultValue={c.description ?? ""} maxLength={8000} className="min-h-40" />
            </Field>
            <Field name="outcomes" label="What learners will be able to do" hint="One per line, up to 12" className="sm:col-span-2">
              <Textarea id="outcomes" name="outcomes" defaultValue={c.outcomes.join("\n")} />
            </Field>
            <Field name="level" label="Level">
              <NativeSelect id="level" name="level" defaultValue={c.level}>
                {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
              </NativeSelect>
            </Field>
            <Field name="accent" label="Cover colour">
              <NativeSelect id="accent" name="accent" defaultValue={c.accent}>
                {ACCENTS.map((a) => <option key={a} value={a}>{a}</option>)}
              </NativeSelect>
            </Field>
            <Field name="instructor_name" label="Instructor name shown to learners"><Input id="instructor_name" name="instructor_name" defaultValue={c.instructor_name ?? ""} maxLength={120} /></Field>
            <Field name="tags" label="Tags" hint="Comma separated, up to 10"><Input id="tags" name="tags" defaultValue={c.tags.join(", ")} maxLength={400} /></Field>
            <Field name="price_rupees" label="Price in ₹, before GST" hint="0 makes the course free. Buyers pay this plus 18% GST at checkout, once the seller GSTIN is saved.">
              <Input id="price_rupees" name="price_rupees" type="number" min={0} step="0.01" defaultValue={(c.price_paise / 100).toFixed(2)} />
            </Field>
          </FormShell>
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-base">Delete course</CardTitle>
          <CardDescription>
            {canDelete
              ? "Removes the course, its modules, lessons, live sessions and assignments. This can't be undone."
              : "Only an unpublished course that nobody has enrolled in can be deleted. Unpublish it instead to hide it."}
          </CardDescription>
        </CardHeader>
        {canDelete && (
          <CardContent>
            <ActionButton action={deleteCourse} fields={{ courseId: c.id }} variant="destructive" size="sm" pendingText="Deleting…" className="items-start">
              Delete this course
            </ActionButton>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
