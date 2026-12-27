"use client";
import Link from "next/link";
import { useActionState } from "react";
import { ArrowRight } from "lucide-react";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { idleState } from "@/lib/action-state";
import type { CourseSuggestion } from "@/lib/database.types";
import { hideSuggestion } from "@/app/(app)/suggestion-actions";
import { CourseEmailsForm } from "./course-emails-form";

/**
 * One paid course for a learner who has been studying steadily or keeps looking at it. Shown only when the card is
 * switched on in Admin > Learning (docs/automation/warm-learners.md). "Not now" hides this course for good.
 */
export function NextCourseCard({ suggestion }: { suggestion: CourseSuggestion }) {
  const [state, formAction] = useActionState(hideSuggestion, idleState);
  return (
    <section aria-labelledby="next-course-title" className="flex flex-col gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-primary">A next step for you</p>
        <h2 id="next-course-title" className="mt-1 text-xl font-semibold tracking-tight">{suggestion.course_title}</h2>
        {suggestion.course_subtitle && <p className="text-sm text-muted-foreground">{suggestion.course_subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/courses/${suggestion.course_slug}`} className={buttonVariants()}>See the course <ArrowRight /></Link>
        <form action={formAction}>
          <input type="hidden" name="slug" value={suggestion.course_slug} />
          <SubmitButton variant="ghost" pendingText="Hiding…">Not now</SubmitButton>
        </form>
        {state.status === "error" && <p className="text-xs text-destructive">{state.message}</p>}
      </div>
      {!suggestion.offers_on && <CourseEmailsForm on={false} compact />}
    </section>
  );
}
