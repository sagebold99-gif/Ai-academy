import type { Metadata } from "next";
import { TeachClass } from "@/components/live/teach-class";
import { getEditableCourse } from "@/lib/lms/builder";

export const metadata: Metadata = { title: "Teach · Live class" };

export default async function TeachPage({ params }: PageProps<"/instructor/courses/[id]/live/[sessionId]/teach">) {
  const { id, sessionId } = await params;
  const course = await getEditableCourse(id);
  return <TeachClass courseId={course.id} sessionId={sessionId} base={`/instructor/courses/${course.id}/live`} />;
}
