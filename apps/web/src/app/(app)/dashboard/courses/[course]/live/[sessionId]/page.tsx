import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, PlayCircle } from "lucide-react";
import { LocalTime } from "@/components/form-shell";
import { ClassClock } from "@/components/live/class-clock";
import { ClassTabs } from "@/components/live/class-tabs";
import { MaterialView } from "@/components/live/material-view";
import { PythonRunner } from "@/components/live/python-runner";
import { Markdown } from "@/components/markdown";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { getCourse } from "@/lib/lms/catalog";
import { getCourseProgress } from "@/lib/lms/learner";
import { getLiveLinks, nowMs, PROVIDER_LABEL, sessionEnds } from "@/lib/lms/live";
import { getClass, getLiveRoom } from "@/lib/lms/live-room";

export const metadata: Metadata = { title: "Live class" };

/** A learner's page for one live class: join link, class notes, learner materials and the in-browser code runner. */
export default async function LearnerClass({ params }: PageProps<"/dashboard/courses/[course]/live/[sessionId]">) {
  const { course: slug, sessionId } = await params;
  await requireUser(`/dashboard/courses/${slug}/live/${sessionId}`);
  const course = await getCourse(slug);
  if (!course) notFound();
  const back = `/dashboard/courses/${course.slug}`;
  const prog = await getCourseProgress(course.id);
  if (!prog.enrollment) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 py-16 text-center">
        <p className="font-medium">Enroll in {course.title} to open its live classes.</p>
        <Link href={`/courses/${course.slug}`} className={buttonVariants()}>Go to the course</Link>
      </div>
    );
  }
  const cls = await getClass(sessionId, course.id);
  if (!cls) notFound();
  const [room, links] = await Promise.all([getLiveRoom(cls.id), getLiveLinks(cls.id)]);

  const header = (
    <div className="flex flex-col gap-2">
      <Link href={back} className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {course.title}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{cls.title}</h1>
      {(room?.topic ?? cls.topic) && <p className="text-muted-foreground">{room?.topic ?? cls.topic}</p>}
      <p className="text-sm text-muted-foreground">
        <LocalTime iso={cls.starts_at} /> · {cls.duration_minutes} min · {PROVIDER_LABEL[cls.provider] ?? cls.provider}
      </p>
    </div>
  );

  if (!room) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">This class is for the live cohort. Its materials open for cohort learners.</p>
      </div>
    );
  }

  const ended = sessionEnds(cls).getTime() < nowMs();
  const tabs = [
    ...room.materials.map((m) => ({ id: m.id, label: m.title, content: <MaterialView material={m} /> })),
    { id: "code", label: "Try the code", content: <PythonRunner initialCode={room.starter_code} title="Python in your browser" /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        {header}
        <div className="flex flex-col items-end gap-2">
          <ClassClock startsAt={cls.starts_at} duration={cls.duration_minutes} />
          {cls.status === "cancelled" ? (
            <p className="text-sm text-muted-foreground">This class was cancelled.</p>
          ) : links?.join_url && !ended ? (
            <a href={links.join_url} target="_blank" rel="noopener noreferrer" className={buttonVariants()}>Join now <ExternalLink /></a>
          ) : !ended ? (
            <p className="text-sm text-muted-foreground">The join link appears 15 minutes before the start.</p>
          ) : links?.recording_url ? (
            <a href={links.recording_url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline" })}>
              <PlayCircle /> Watch the recording
            </a>
          ) : (
            <p className="text-sm text-muted-foreground">No recording yet.</p>
          )}
        </div>
      </div>

      {(cls.description || room.learner_notes_md) && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Class notes</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4">
            {cls.description && <p className="whitespace-pre-line text-sm">{cls.description}</p>}
            {room.learner_notes_md && <Markdown>{room.learner_notes_md}</Markdown>}
          </CardContent>
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Slides, notebooks and code</h2>
        <ClassTabs tabs={tabs} />
        <p className="text-xs text-muted-foreground">Code runs in your browser. Nothing is sent to our servers or saved, so copy anything you want to keep.</p>
      </section>
    </div>
  );
}
