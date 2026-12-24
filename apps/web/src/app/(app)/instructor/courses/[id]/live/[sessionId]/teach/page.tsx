import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, NotebookPen } from "lucide-react";
import { ClassClock } from "@/components/live/class-clock";
import { ClassTabs } from "@/components/live/class-tabs";
import { MaterialView } from "@/components/live/material-view";
import { PythonRunner } from "@/components/live/python-runner";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getEditableCourse } from "@/lib/lms/builder";
import { getLiveLinks } from "@/lib/lms/live";
import { getClass, getLiveRoom } from "@/lib/lms/live-room";

export const metadata: Metadata = { title: "Teach · Live class" };

/** The instructor's console during class: deck and notebooks on the left, speaker notes on the right, live code a tab away. */
export default async function TeachClass({ params }: PageProps<"/instructor/courses/[id]/live/[sessionId]/teach">) {
  const { id, sessionId } = await params;
  const course = await getEditableCourse(id);
  const cls = await getClass(sessionId, course.id);
  if (!cls) notFound();
  const [room, links] = await Promise.all([getLiveRoom(cls.id), getLiveLinks(cls.id)]);
  if (!room) notFound();
  const prepare = `/instructor/courses/${course.id}/live/${cls.id}`;

  const tabs = [
    ...room.materials.map((m) => ({
      id: m.id,
      label: `${m.title}${m.audience === "instructor" ? " (instructors only)" : ""}`,
      content: <MaterialView material={m} tall />,
    })),
    { id: "code", label: "Live code", content: <PythonRunner initialCode={room.starter_code} title="Live code (Python in the browser)" /> },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={prepare} className="mb-1 flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Back to class plan
          </Link>
          <h2 className="text-xl font-semibold tracking-tight">{cls.title}</h2>
          {room.topic && <p className="text-sm text-muted-foreground">{room.topic}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ClassClock startsAt={cls.starts_at} duration={cls.duration_minutes} />
          {cls.status === "cancelled" && <Badge variant="secondary">Cancelled</Badge>}
          {links?.join_url && cls.status !== "cancelled" && (
            <a href={links.join_url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm" })}>
              Open meeting <ExternalLink />
            </a>
          )}
          <Link href={prepare} className={buttonVariants({ size: "sm", variant: "outline" })}>
            <NotebookPen /> Edit materials
          </Link>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {room.materials.length === 0 && (
            <p className="mb-3 text-sm text-muted-foreground">
              No deck or notebook yet. <Link href={prepare} className="text-primary hover:underline">Add them on the class plan</Link>.
            </p>
          )}
          <ClassTabs tabs={tabs} />
        </div>
        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Speaker notes</CardTitle></CardHeader>
            <CardContent>
              {room.speaker_notes_md ? <Markdown className="prose-sm">{room.speaker_notes_md}</Markdown> : (
                <p className="text-sm text-muted-foreground">No speaker notes. <Link href={prepare} className="text-primary hover:underline">Write some</Link>.</p>
              )}
            </CardContent>
          </Card>
          {cls.description && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Agenda</CardTitle></CardHeader>
              <CardContent><p className="whitespace-pre-line text-sm">{cls.description}</p></CardContent>
            </Card>
          )}
          {room.learner_notes_md && (
            <details className="rounded-lg border border-border p-4">
              <summary className="cursor-pointer text-sm font-medium">Class notes learners see</summary>
              <Markdown className="prose-sm mt-3">{room.learner_notes_md}</Markdown>
            </details>
          )}
          <p className="text-xs text-muted-foreground">Learners never see your speaker notes or items marked instructors only.</p>
        </aside>
      </div>
    </div>
  );
}
