import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { LearnerClassView } from "@/components/live/learner-class";
import { isUuid } from "@/lib/lms/builder";
import { getLiveLinks } from "@/lib/lms/live";
import { getClass, getLiveRoom } from "@/lib/lms/live-room";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "View as learner · Live class" };

/** The learner's class page, for whoever teaches the class. It opens before the course is published too. */
export default async function PreviewClass({ params }: PageProps<"/instructor/preview/[sessionId]">) {
  const { sessionId } = await params;
  if (!isUuid(sessionId)) notFound();
  const [cls, room, links] = await Promise.all([getClass(sessionId), getLiveRoom(sessionId), getLiveLinks(sessionId)]);
  // `editor` is true only for whoever teaches this class (live_class_room checks).
  if (!cls || !room?.editor) notFound();
  const supabase = await createClient();
  const { data: course } = await supabase.from("courses").select("title, status").eq("id", cls.course_id).maybeSingle();
  return (
    <>
      <p className="flex items-start gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
        <Eye className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>
          <span className="font-medium">This is what your learners see.</span> Speaker notes and items marked only
          instructors are left out, and the join link appears when it does for them. Close this tab to go back.
          {course && course.status !== "published" && " Learners can open it once the course is published."}
        </span>
      </p>
      <LearnerClassView cls={cls} room={room} links={links} course={{ title: course?.title ?? "Your course" }} />
    </>
  );
}
