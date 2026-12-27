import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, UserRound } from "lucide-react";
import { AgentAvatar } from "@/components/agent-avatar";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSharedAnswer } from "@/lib/lms/shared-answers";
import { TUTOR_PERSONA } from "@/lib/tutor-persona";
import { formatDate } from "@/lib/locale";

// A shared link is for the people it was sent to, not for search engines. No referrer, so the token in the address
// isn't passed on to sites linked from here.
export const metadata: Metadata = {
  title: "A shared tutor answer",
  description: "A question about a lesson and the answer from the Ship AI Academy tutor.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

async function Shared({ params }: { params: PageProps<"/share/answer/[token]">["params"] }) {
  const { token } = await params;
  const a = await getSharedAnswer(token);
  if (!a) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">This link doesn&apos;t work</h1>
        <p className="text-muted-foreground">The person who shared it may have turned it off, or the link is incomplete.</p>
        <Link href="/courses" className={buttonVariants({ variant: "outline" })}>Browse courses</Link>
      </div>
    );
  }
  const byTeacher = a.answered_by === "staff";
  return (
    <article className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">
          Shared from <Link href={`/courses/${a.course_slug}`} className="font-medium text-primary hover:underline">{a.course_title}</Link>
          {a.lesson_title && <> · {a.lesson_title}</>}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">A question about this lesson</h1>
        <p className="text-xs text-muted-foreground">Shared on {formatDate(a.shared_at)}</p>
      </header>

      <section aria-label="Question" className="flex justify-end">
        <p className="max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-4 py-3 text-sm text-primary-foreground">{a.question}</p>
      </section>

      <section aria-label="Answer" className="flex items-start gap-3">
        {byTeacher ? (
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-muted ring-1 ring-border"><UserRound className="size-4" /></span>
        ) : (
          <AgentAvatar agent="tutor" icon className="size-9" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">{byTeacher ? "A teacher" : `${TUTOR_PERSONA.name} · ${TUTOR_PERSONA.role}`}</span>
          <div className="whitespace-pre-wrap rounded-2xl rounded-tl-sm border border-border bg-card px-4 py-3 text-sm">{a.answer}</div>
          {!byTeacher && <p className="text-[11px] text-muted-foreground">{TUTOR_PERSONA.smallPrint}</p>}
        </div>
      </section>

      <div className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-muted/30 p-5 sm:flex-row sm:items-center">
        <p className="flex-1 text-sm">Learners in <span className="font-medium">{a.course_title}</span> can ask {TUTOR_PERSONA.name} about every lesson.</p>
        <Link href={`/courses/${a.course_slug}`} className={buttonVariants()}>See the course <ArrowRight /></Link>
      </div>
    </article>
  );
}

export default function SharedAnswerPage({ params }: PageProps<"/share/answer/[token]">) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
      <Suspense fallback={<div className="flex flex-col gap-4"><Skeleton className="h-6 w-64" /><Skeleton className="h-16" /><Skeleton className="h-40" /></div>}>
        <Shared params={params} />
      </Suspense>
    </div>
  );
}
