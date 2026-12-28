import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, Bot } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell, LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/dal";
import type { DiscussionAction, DiscussionThreadView } from "@/lib/database.types";
import { getCourse } from "@/lib/lms/catalog";
import { createClient } from "@/lib/supabase/server";
import { moderate, postReply } from "../actions";

export const metadata: Metadata = { title: "Course question" };

function ModButton({ threadId, replyId, act, children }: { threadId?: string; replyId?: string; act: DiscussionAction; children: React.ReactNode }) {
  return (
    <ActionButton action={moderate} fields={{ threadId: threadId ?? "", replyId: replyId ?? "", action: act }} size="sm" variant="ghost" pendingText="…">
      {children}
    </ActionButton>
  );
}

export default async function ThreadPage({ params }: PageProps<"/dashboard/courses/[course]/discussion/[thread]">) {
  const { course: slug, thread: threadId } = await params;
  await requireUser(`/dashboard/courses/${slug}/discussion/${threadId}`);
  const course = await getCourse(slug);
  if (!course || !/^[0-9a-f-]{36}$/.test(threadId)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("discussion_thread", { _thread_id: threadId });
  if (error || !data) notFound();
  const view = data as DiscussionThreadView;
  if (view.thread.course_id !== course.id) notFound();
  const t = view.thread;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Link href={`/dashboard/courses/${course.slug}/discussion`} className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {course.title} discussion
      </Link>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <CardTitle className="text-lg">{t.title}</CardTitle>
            <span className="flex gap-2">
              {t.hidden && <Badge variant="outline">Hidden</Badge>}
              <Badge variant={t.status === "answered" ? "default" : "secondary"}>{t.status === "answered" ? "Answered" : "Open"}</Badge>
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{t.author}{t.mine ? " (you)" : ""} · <LocalTime iso={t.created_at} /></p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="whitespace-pre-wrap text-sm">{t.body}</p>
          {view.can_moderate && (
            <div className="flex flex-wrap gap-1 border-t border-border pt-3">
              <ModButton threadId={t.id} act={t.pinned ? "unpin" : "pin"}>{t.pinned ? "Unpin" : "Pin"}</ModButton>
              <ModButton threadId={t.id} act={t.status === "answered" ? "reopen" : "answered"}>{t.status === "answered" ? "Reopen" : "Mark answered"}</ModButton>
              <ModButton threadId={t.id} act={t.hidden ? "show" : "hide"}>{t.hidden ? "Show again" : "Hide question"}</ModButton>
            </div>
          )}
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">{view.replies.length === 0 ? "No replies yet" : `${view.replies.length} ${view.replies.length === 1 ? "reply" : "replies"}`}</h2>
        {view.replies.map((r) => (
          <div key={r.id} className={`flex flex-col gap-2 rounded-xl border p-4 ${r.by_staff ? "border-primary/40 bg-primary/5" : "border-border"}`}>
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{r.by_agent ? "Ada" : r.author}{r.mine ? " (you)" : ""}</span>
              {r.by_agent && <span className="inline-flex items-center gap-1 text-primary"><Bot className="size-3.5" /> AI tutor</span>}
              {r.by_staff && <span className="inline-flex items-center gap-1 text-primary"><BadgeCheck className="size-3.5" /> Instructor</span>}
              <LocalTime iso={r.created_at} />
              {r.hidden && <Badge variant="outline">Hidden</Badge>}
            </p>
            <p className="whitespace-pre-wrap text-sm">{r.body}</p>
            {view.can_moderate && (
              <div><ModButton replyId={r.id} act={r.hidden ? "show" : "hide"}>{r.hidden ? "Show again" : "Hide reply"}</ModButton></div>
            )}
          </div>
        ))}
      </section>

      <Card>
        <CardContent className="pt-5">
          <FormShell action={postReply} submitLabel="Post reply" pendingText="Posting…" resetOnOk>
            <input type="hidden" name="threadId" value={t.id} />
            <Field name="body" label="Your reply">
              <Textarea id="body" name="body" minLength={2} maxLength={4000} required className="min-h-24" />
            </Field>
          </FormShell>
        </CardContent>
      </Card>
    </div>
  );
}
