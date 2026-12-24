import Link from "next/link";
import { plural } from "@/lib/utils";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getEditableCourse } from "@/lib/lms/builder";
import { setCourseStatus } from "@/app/learn/actions";
import { CourseTabs } from "./tabs";

export default async function CourseBuilderLayout({ children, params }: LayoutProps<"/instructor/courses/[id]">) {
  const { id } = await params;
  const course = await getEditableCourse(id);
  const published = course.status === "published";
  return (
    <div className="flex flex-col gap-5">
      <Link href="/instructor" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All courses
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{course.title}</h1>
            <Badge variant={published ? "default" : "secondary"}>{course.status}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {plural(course.modules.length, "module")} · {plural(course.lessonCount, "lesson")}
            {published ? " · learners see changes to lesson content right away; to remove a module or lesson, unpublish first" : ""}
          </p>
        </div>
        <div className="flex items-start gap-2">
          {published ? (
            <Link href={`/courses/${course.slug}`} className={buttonVariants({ variant: "outline", size: "sm" })} target="_blank">
              View live page <ExternalLink className="size-3.5" />
            </Link>
          ) : (
            // The public course page only shows published courses, so a draft has no page to preview yet.
            <span className="self-center text-xs text-muted-foreground">Public page appears once published</span>
          )}
          <ActionButton action={setCourseStatus} fields={{ courseId: course.id, status: published ? "draft" : "published" }}
            variant={published ? "outline" : "default"} size="sm" className="items-end" pendingText={published ? "Unpublishing…" : "Publishing…"}
            confirm={published ? `Unpublish "${course.title}"? It disappears from the catalogue and new learners can't enrol.` : `Publish "${course.title}"? Anyone can then see it in the catalogue and enrol.`}>
            {published ? "Unpublish" : "Publish"}
          </ActionButton>
        </div>
      </div>
      <CourseTabs base={`/instructor/courses/${course.id}`} />
      {children}
    </div>
  );
}
