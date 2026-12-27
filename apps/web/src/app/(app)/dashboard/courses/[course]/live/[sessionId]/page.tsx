import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { LearnerClassView } from "@/components/live/learner-class";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/dal";
import { getCourse } from "@/lib/lms/catalog";
import { getCourseProgress } from "@/lib/lms/learner";
import { getLiveLinks } from "@/lib/lms/live";
import { getClass, getLiveRoom } from "@/lib/lms/live-room";

export const metadata: Metadata = { title: "Live class" };

/** A learner's page for one live class: join link, class notes, learner materials and the in-browser code runner. */
export default async function LearnerClass({ params }: PageProps<"/dashboard/courses/[course]/live/[sessionId]">) {
  const { course: slug, sessionId } = await params;
  await requireUser(`/dashboard/courses/${slug}/live/${sessionId}`);
  const course = await getCourse(slug);
  if (!course) notFound();
  const prog = await getCourseProgress(course.id);
  const cls = await getClass(sessionId, course.id);
  if (!prog.enrollment) {
    // Whoever teaches the class sees it as a learner does, without having to enroll.
    if (cls && (await getLiveRoom(cls.id))?.editor) redirect(`/instructor/preview/${cls.id}`);
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 py-16 text-center">
        <p className="font-medium">Enroll in {course.title} to open its live classes.</p>
        <Link href={`/courses/${course.slug}`} className={buttonVariants()}>Go to the course</Link>
      </div>
    );
  }
  if (!cls) notFound();
  const [room, links] = await Promise.all([getLiveRoom(cls.id), getLiveLinks(cls.id)]);
  return <LearnerClassView cls={cls} room={room} links={links} course={{ title: course.title, href: `/dashboard/courses/${course.slug}` }} />;
}
