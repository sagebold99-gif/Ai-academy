import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Briefcase, FileText, MessagesSquare, Presentation } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Career help",
  description: "How to turn an AI Academy course into a portfolio, a better resume and a stronger interview for AI engineering roles.",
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
];

export default function CareersPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-12 px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Career help</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">
          A course helps most when you can show what you built and explain why you built it that way. This page covers how
          to do that, and the help you can ask for along the way.
        </p>
        <p className="max-w-2xl text-sm text-muted-foreground">
          We don&apos;t promise jobs or placements. We help you get your work into a shape that hiring teams can judge.
        </p>
      </div>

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
        <div className="flex flex-col gap-2 rounded-2xl border border-border p-6">
          <Briefcase className="size-5 text-primary" />
          <h2 className="font-semibold">Ask for a 1:1 session</h2>
          <p className="text-sm text-muted-foreground">
            Learners in a course&apos;s live cohort can ask for a capstone review, a mock interview, a resume review, a career
            chat or a doubt session with the instructor.
          </p>
          <Link href="/dashboard/sessions" className="mt-auto inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">
            Ask for a session <ArrowRight className="size-4" />
          </Link>
        </div>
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
