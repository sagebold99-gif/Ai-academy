import type { Metadata } from "next";
import { ActionButton } from "@/components/action-form";
import { AutosaveTextarea } from "@/components/autosave";
import { Field, FormShell } from "@/components/form-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/dal";
import { getEditableCourse } from "@/lib/lms/builder";
import type { InstructorProfile } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { LEVEL_LABEL } from "@/lib/lms/format";
import { ACCENTS, LEVELS } from "@/lib/validation/builder";
import { deleteCourse, saveCohortTier, saveInstructorProfile, updateCourseDetails } from "../../../actions";

export const metadata: Metadata = { title: "Course details · Instructor" };

export default async function CourseDetails({ params }: PageProps<"/instructor/courses/[id]/details">) {
  const { id } = await params;
  const [c, user] = await Promise.all([getEditableCourse(id), requireUser()]);
  const canDelete = c.status !== "published" && !c.hasEnrollments;
  // Null when the database doesn't have the instructor profile update yet: the form still shows, empty.
  const { data: profileRaw } = await (await createClient()).rpc("staff_instructor_profile", { _course_id: c.id });
  const profile: InstructorProfile = { headline: null, bio: null, link_url: null, ...(profileRaw ?? {}) };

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
              <AutosaveTextarea id="description" name="description" defaultValue={c.description ?? ""} maxLength={8000} className="min-h-40"
                draft={{ userId: user.id, page: `/instructor/courses/${c.id}`, field: "description" }} />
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
            <Field name="price_rupees" label="Self-paced price in ₹, before GST" hint="0 makes the course free. Buyers pay this plus 18% GST at checkout, once the seller GSTIN is saved. The live cohort price is set below.">
              <Input id="price_rupees" name="price_rupees" type="number" min={0} step="0.01" defaultValue={(c.price_paise / 100).toFixed(2)} />
            </Field>
          </FormShell>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Live cohort tier</CardTitle>
          <CardDescription>
            Sell a live cohort next to the self-paced course. Cohort learners also get the live classes you mark
            &quot;Live cohort only&quot; and can book 1:1 sessions. Leave the price empty to sell self-paced only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={saveCohortTier} submitLabel="Save cohort tier" className="grid gap-5 sm:grid-cols-2">
            <input type="hidden" name="courseId" value={c.id} />
            <Field name="cohort_price_rupees" label="Cohort price in ₹, before GST" hint="Empty means no cohort tier">
              <Input id="cohort_price_rupees" name="cohort_price_rupees" type="number" min={1} step="0.01"
                defaultValue={c.cohort_price_paise == null ? "" : (c.cohort_price_paise / 100).toFixed(2)} />
            </Field>
            <Field name="cohort_starts_on" label="Next cohort starts on" hint="Optional">
              <Input id="cohort_starts_on" name="cohort_starts_on" type="date" defaultValue={c.cohort_starts_on ?? ""} />
            </Field>
            <Field name="cohort_seats" label="Seats" hint="Optional. Sales stop when it's full">
              <Input id="cohort_seats" name="cohort_seats" type="number" min={1} max={500} defaultValue={c.cohort_seats ?? ""} />
            </Field>
            <Field name="cohort_details" label="What the cohort includes" hint="One or two lines buyers see, for example the weekly class time" className="sm:col-span-2">
              <Textarea id="cohort_details" name="cohort_details" maxLength={1000} defaultValue={c.cohort_details ?? ""} />
            </Field>
          </FormShell>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">About the instructor</CardTitle>
          <CardDescription>
            Shown on the public course page under the instructor&apos;s name. Write only what is true and you are happy
            for buyers to read. Leave everything empty and the section stays hidden.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={saveInstructorProfile} submitLabel="Save instructor profile" className="grid gap-5">
            <input type="hidden" name="courseId" value={c.id} />
            <Field name="headline" label="Headline" hint="One line, for example your current role">
              <Input id="headline" name="headline" defaultValue={profile.headline ?? ""} maxLength={160} />
            </Field>
            <Field name="bio" label="Short bio" hint="What you have built and why you teach this. Up to 2,000 characters">
              <Textarea id="bio" name="bio" defaultValue={profile.bio ?? ""} maxLength={2000} className="min-h-32" />
            </Field>
            <Field name="link_url" label="Profile link" hint="Optional, for example LinkedIn or GitHub. Must start with https://">
              <Input id="link_url" name="link_url" type="url" defaultValue={profile.link_url ?? ""} maxLength={300} />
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
