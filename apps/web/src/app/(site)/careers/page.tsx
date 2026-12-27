import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Briefcase, FileText, MessagesSquare, Presentation } from "lucide-react";
import { Scene } from "@/components/lms/scene";
import { buttonVariants } from "@/components/ui/button";
import { getSessionUser } from "@/lib/auth/dal";
import { canBookSession, getCareerSkills, getMySkillCheck, getSkillModules } from "@/lib/career";

export const metadata: Metadata = {
  title: "Career help",
  description: "Practise soft skills with one-minute work scenes, and turn a Ship AI Academy course into a portfolio, a better resume and a stronger interview.",
  alternates: { canonical: "/careers" },
};

const TOPICS: { course: string; slug: string; points: string[] }[] = [
  {
    course: "Intro to LLM Engineering",
    slug: "intro-to-llm-engineering",
    points: ["How tokens, context windows and sampling settings change an answer", "Prompting with structure and examples", "Calling a model from code and handling its failures"],
  },
  {
    course: "Shipping RAG to Production",
    slug: "shipping-rag-to-production",
    points: ["Choosing chunking, embedding and reranking with numbers from your own data", "Measuring retrieval and answer quality, not just eyeballing it", "Cutting cost and latency without losing quality"],
  },
  {
    course: "Agentic System Design",
    slug: "agentic-system-design",
    points: ["When not to build an agent", "Tool design, context and memory", "Guardrails, human approval and agent evals"],
  },
  {
    course: "Forward Deployed AI Engineer",
    slug: "forward-deployed-ai-engineer",
    points: ["Turning a messy first customer call into a scoped plan", "Connecting to the customer's own data and systems without breaking them", "Handing over a system the customer can run without you"],
  },
  {
    course: "Data Science: From Questions to Decisions",
    slug: "data-science",
    points: ["Turning a vague business question into one data can answer", "Checking and cleaning data before you trust a number", "Explaining a result and how sure you are to the people who decide"],
  },
  {
    course: "Machine Learning in Practice",
    slug: "machine-learning",
    points: ["Picking a baseline and a metric that match the decision", "Validation that doesn't leak, and tests that catch drift", "Shipping a model and knowing when to retrain it"],
  },
];

/** 1:1 sessions come with the live cohort, so only learners who can book one see the card. */
async function SessionCard() {
  if (!(await canBookSession())) return null;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border p-6">
      <Briefcase className="size-5 text-primary" />
      <h2 className="font-semibold">Ask for a 1:1 session</h2>
      <p className="text-sm text-muted-foreground">
        You&apos;re in a live cohort, so you can ask for a capstone review, a mock interview, a resume review, a career
        chat or a doubt session with the instructor.
      </p>
      <Link href="/dashboard/sessions" className="mt-auto inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">
        Ask for a session <ArrowRight className="size-4" />
      </Link>
    </div>
  );
}

/** The learner's next step, or the way in for a visitor. Empty until the check is open. */
async function NextStep() {
  const [career, user] = await Promise.all([getCareerSkills(), getSessionUser()]);
  if (!career.open) return null;
  const result = user && !user.profile.is_suspended ? (await getMySkillCheck()).result : null;
  const mods = result ? await getSkillModules(result.skills) : null;
  const next = result?.skills.find((s) => { const m = mods?.get(s.slug); return m && m.done < m.total; });
  const practice = next && mods?.get(next.slug);
  const [title, text, href, label] = next && practice
    ? [`Your next practice: ${next.title}`, `${practice.done} of ${practice.total} lessons done.`, practice.href, practice.done ? "Continue" : "Start"]
    : result
      ? ["You've finished every practice", "Look back at your answers, or take the check again.", "/dashboard/skills", "See my result"]
      : ["Find out what to practise first", "12 short work situations, about 10 minutes, free. Only you see your result.", "/dashboard/skills", "Take the skill check"];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-5">
        <div>
          <p className="font-semibold">{title}</p>
          <p className="text-sm text-muted-foreground">{text}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {next && <Link href="/dashboard/skills" className={buttonVariants({ variant: "outline" })}>My plan</Link>}
          <Link href={href} className={buttonVariants()}>{label} <ArrowRight /></Link>
        </div>
      </div>
      <ul className="grid gap-4 sm:grid-cols-3">
        {career.skills.map((s) => (
          <li key={s.slug} className="flex flex-col gap-1 rounded-xl border border-border p-4">
            <Link href={`/learn/${s.course_slug}/${s.lesson_slug}`} className="font-medium hover:underline">{s.title}</Link>
            <p className="text-sm text-muted-foreground">{s.summary}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SAMPLE_REPLIES = [
  { rating: "poor" as const, text: "“All good. See you at the demo.”", feedback: "The client may find the mistake in the room. Then the problem is no longer the number, it's your word." },
  { rating: "ok" as const, text: "“There's a small issue. I'll look into it tonight.”", feedback: "Honest, but vague. Vikram goes home without knowing that the headline number is wrong." },
  { rating: "best" as const, text: "“The 92 is wrong. It's 78. Here's my plan.”", feedback: "He gets the news, the size of it and the next step in one breath, while there is still an evening to fix the slide." },
  { rating: "poor" as const, text: "“The data team gave us a bad test set.”", feedback: "It may even be true. It still sounds like looking for someone to blame, and it doesn't say what happens next." },
];

export default function CareersPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-12 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Career help</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">
          A course helps most when you can show what you built and explain why you built it that way. This page covers how
          to do that, and gives you free practice for the conversations around the work.
        </p>
        <p className="max-w-2xl text-sm text-muted-foreground">
          We don&apos;t promise jobs or placements. We help you get your work into a shape that hiring teams can judge.
        </p>
      </div>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Practise the hard conversations</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Interviews and jobs both turn on moments like this one. Watch, choose what you would say, then see a strong reply.
          </p>
        </div>
        <Scene title="Giving bad news early" question="Vikram is waiting. What do you say next?" src="/scenes/giving-bad-news-early.mp4" ask={35.2} reply={36.87}
          options={SAMPLE_REPLIES}
          transcript={(
            <div className="flex flex-col gap-1 text-muted-foreground">
              <p>Thursday, 6:02 PM. The client demo is tomorrow at 10 AM.</p>
              <p><strong>Ananya:</strong> The client demo is tomorrow morning, and I&apos;ve just found a mistake. Most of our test questions were also in the training data. So our accuracy isn&apos;t 92%. It&apos;s 78.</p>
              <p><strong>Vikram:</strong> Ananya! Great work this week. The client loves the 92%. It&apos;s on slide one.</p>
              <p><strong>Ananya:</strong> Vikram... about that number.</p>
              <p><strong>Vikram:</strong> Please tell me it&apos;s good news. Their director is flying in for this.</p>
              <p><strong>A strong reply, Ananya:</strong> The 92 is wrong. The real number is 78. I found it an hour ago, and I&apos;d rather you hear it tonight than in front of the client. You&apos;ll have a corrected slide by 8, with what we can still promise.</p>
              <p><strong>Vikram:</strong> Not what I wanted to hear. But tonight, we can still fix it. Show me.</p>
            </div>
          )} />
        <Suspense fallback={null}><NextStep /></Suspense>
      </section>

      <section className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-2xl border border-border p-6">
          <Presentation className="size-5 text-primary" />
          <h2 className="font-semibold">Turn your capstone into proof</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Put the code in a public repository with a short README: the problem, the design, and how to run it.</li>
            <li>Add your design doc and the numbers behind each choice, such as retrieval scores, latency and cost per request.</li>
            <li>Write down what you tried that didn&apos;t work. Interviewers ask about trade-offs more than tools.</li>
          </ul>
        </div>
        <div className="flex flex-col gap-2 rounded-2xl border border-border p-6">
          <FileText className="size-5 text-primary" />
          <h2 className="font-semibold">Write the resume line</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Lead with what the system does and who uses it, then what you changed.</li>
            <li>Use numbers you measured yourself. Leave out numbers you can&apos;t explain.</li>
            <li>Link the repository and the certificate. Anyone can check a certificate by its code on this site.</li>
          </ul>
        </div>
        <Suspense fallback={null}><SessionCard /></Suspense>
        <div className="flex flex-col gap-2 rounded-2xl border border-border p-6">
          <MessagesSquare className="size-5 text-primary" />
          <h2 className="font-semibold">Ask in the course discussion</h2>
          <p className="text-sm text-muted-foreground">
            Every course has a discussion for questions about lessons, labs and capstones. Other learners can reply, and
            the instructor answers there.
          </p>
          <Link href="/dashboard" className="mt-auto inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">
            Go to My learning <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold tracking-tight">What interviews tend to probe, by course</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {TOPICS.map((t) => (
            <div key={t.slug} className="flex flex-col gap-2 rounded-xl border border-border p-4">
              <Link href={`/courses/${t.slug}`} className="font-medium hover:underline">{t.course}</Link>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {t.points.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <div>
        <Link href="/courses" className={buttonVariants({ variant: "outline" })}>Browse courses</Link>
      </div>
    </div>
  );
}
