import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageCircle, Pin } from "lucide-react";
import { Field, FormShell, LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/dal";
import type { DiscussionList } from "@/lib/database.types";
import { getCourse } from "@/lib/lms/catalog";
import { createClient } from "@/lib/supabase/server";
import { askQuestion } from "./actions";

export const metadata: Metadata = { title: "Course discussion" };

export default async function DiscussionPage({ params }: PageProps<"/dashboard/courses/[course]/discussion">) {
  const { course: slug } = await params;
  await requireUser(`/dashboard/courses/${slug}/discussion`);
  const course = await getCourse(slug);
  if (!course) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("discussion_threads", { _course_id: course.id });
  const back = (
    <Link href={`/dashboard/courses/${course.slug}`} className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> {course.title}
    </Link>
  );
  if (error) {
    const text = error.code === "42501"
      ? `Enroll in ${course.title} to join its discussion.`
      : "The course discussion isn't switched on yet. Please check back soon.";
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 py-16 text-center">
        <p className="font-medium">{text}</p>
        <Link href={`/courses/${course.slug}`} className={buttonVariants()}>Go to the course</Link>
      </div>
    );
  }
  const list = data as DiscussionList;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <div className="flex flex-col gap-2">
        {back}
        <h1 className="text-2xl font-semibold tracking-tight">Discussion</h1>
        <p className="text-sm text-muted-foreground">
          Ask about the lessons, labs or your capstone. Other learners on this course can reply, and the instructor answers
          here. You get an email when the instructor answers your question.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ask a question</CardTitle>
          <CardDescription>Shown with your first name and last initial. Please don&apos;t share keys or personal details.</CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={askQuestion} submitLabel="Post question" pendingText="Posting…">
            <input type="hidden" name="courseId" value={course.id} />
            <input type="hidden" name="courseSlug" value={course.slug} />
            <Field name="title" label="Question in one line">
              <Input id="title" name="title" minLength={5} maxLength={160} required />
            </Field>
            <Field name="body" label="Details" hint="What you tried, what happened, and the lesson it's about">
              <Textarea id="body" name="body" minLength={10} maxLength={4000} required className="min-h-28" />
            </Field>
          </FormShell>
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Questions</h2>
        {list.threads.length === 0 && <p className="text-sm text-muted-foreground">No questions yet. Be the first to ask.</p>}
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {list.threads.map((t) => (
            <li key={t.id}>
              <Link href={`/dashboard/courses/${course.slug}/discussion/${t.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-accent/40">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="flex items-center gap-2 font-medium">
                    {t.pinned && <Pin className="size-4 text-primary" aria-label="Pinned" />}
                    <span className="truncate">{t.title}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t.author}{t.mine ? " (you)" : ""} · <LocalTime iso={t.created_at} />
                  </p>
                </div>
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  {t.hidden && <Badge variant="outline">Hidden</Badge>}
                  <Badge variant={t.status === "answered" ? "default" : "secondary"}>{t.status === "answered" ? "Answered" : "Open"}</Badge>
                  <span className="inline-flex items-center gap-1"><MessageCircle className="size-4" />{t.reply_count} {t.reply_count === 1 ? "reply" : "replies"}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
