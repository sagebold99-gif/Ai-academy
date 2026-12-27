import type { Metadata } from "next";
import { ClassPlan } from "@/components/live/class-plan";
import { getEditableCourse } from "@/lib/lms/builder";

export const metadata: Metadata = { title: "Prepare class · Instructor" };

export default async function PrepareClass({ params, searchParams }: PageProps<"/instructor/courses/[id]/live/[sessionId]">) {
  const { id, sessionId } = await params;
  const { edit } = await searchParams;
  const course = await getEditableCourse(id);
  const base = `/instructor/courses/${course.id}/live`;
  return <ClassPlan courseId={course.id} sessionId={sessionId} base={base} back={{ href: base, label: "All live sessions" }} editing={edit === "1"} />;
}
