import Link from "next/link";
import { ArrowLeft, ExternalLink, PlayCircle } from "lucide-react";
import { LocalTime } from "@/components/form-shell";
import { ClassClock } from "@/components/live/class-clock";
import { ClassTabs } from "@/components/live/class-tabs";
import { MaterialView } from "@/components/live/material-view";
import { PythonRunner } from "@/components/live/python-runner";
import { Markdown } from "@/components/markdown";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { nowMs, PROVIDER_LABEL, sessionEnds, type LiveLinks } from "@/lib/lms/live";
import { asLearner, learnerJoinUrl, type LiveRoom } from "@/lib/lms/live-materials";
import type { ClassRow } from "@/lib/lms/live-room";

/**
 * One class as its learners see it: the learner's class page and the instructor's "View as learner" both show this, so
 * they can't drift apart. Whoever is looking, instructor-only items and speaker notes are left out here. `room` is
 * null for a learner this class is not for.
 */
export function LearnerClassView({ cls, room: full, links, course }: { cls: ClassRow; room: LiveRoom | null; links: LiveLinks | null; course: { title: string; href?: string } }) {
  const room = full && asLearner(full);
  const header = (
    <div className="flex flex-col gap-2">
      {course.href ? (
        <Link href={course.href} className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> {course.title}
        </Link>
      ) : <p className="text-sm text-muted-foreground">{course.title}</p>}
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

  const now = nowMs();
  const ended = sessionEnds(cls).getTime() < now;
  const joinUrl = learnerJoinUrl(links, room.editor, now);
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
          ) : joinUrl && !ended ? (
            <a href={joinUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants()}>Join now <ExternalLink /></a>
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
