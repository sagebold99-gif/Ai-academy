import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, CircleCheck, X } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { getCareerSkills, getMySkillCheck, getSkillModules, type SkillModule } from "@/lib/career";
import type { SkillAnswer, SkillCheckResult, SkillResult } from "@/lib/database.types";
import { skillBand } from "@/lib/validation/career";
import { deleteChecks } from "./actions";
import { CheckForm, ConsentForm } from "./check-form";

export const metadata: Metadata = { title: "Soft-skills practice" };

function DeleteButton() {
  return (
    <ActionButton action={deleteChecks} fields={{ confirm: "delete" }} variant="outline" size="sm" pendingText="Deleting…"
      confirm="Delete all your skill check answers and results? This can't be undone.">
      Delete my answers and results
    </ActionButton>
  );
}

function Consent() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Before you start</CardTitle>
        <CardDescription>12 short work situations, about 10 minutes. For each one, pick the best and the worst reply.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>We store your answers and your points, only to choose which practice to show you first.</li>
          <li>Only you can see your result. Our staff see totals, and only once 10 or more people have finished.</li>
          <li>Your result never goes to an AI model, an employer, a certificate, a leaderboard or an email.</li>
          <li>You can delete it here at any time. Otherwise we delete it after 12 months. Copies in our backups go within 30 days after that.</li>
        </ul>
        <ConsentForm />
      </CardContent>
    </Card>
  );
}

function Review({ a }: { a: SkillAnswer }) {
  const text = (id: string) => a.options.find((o) => o.id === id)?.text ?? "";
  const row = (label: string, picked: string, right: string, why: string) => (
    <div className="flex flex-col gap-1">
      <p className="flex items-start gap-2">
        {picked === right ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Matches" /> : <X className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Different" />}
        <span><span className="font-medium">{label}:</span> {text(right)}</span>
      </p>
      {picked !== right && <p className="pl-6 text-muted-foreground">You picked: {text(picked)}</p>}
      <p className="pl-6 text-muted-foreground">{why}</p>
    </div>
  );
  return (
    <li className="flex flex-col gap-3 border-t border-border py-4 text-sm">
      <p className="leading-relaxed">{a.body}</p>
      {row("Best reply", a.picked_best, a.best, a.best_why)}
      {row("Worst reply", a.picked_worst, a.worst, a.worst_why)}
    </li>
  );
}

function Skill({ s, n, mod }: { s: SkillResult; n: number; mod?: SkillModule }) {
  const band = skillBand(s.points, s.max);
  const finished = !!mod && mod.done === mod.total;
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-border p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{n}</span>
          <div>
            <h2 className="font-semibold">{s.title}</h2>
            <p className="text-sm text-muted-foreground">{band.text}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{band.label}</Badge>
          <span className="text-sm tabular-nums text-muted-foreground">{s.points} of {s.max} points</span>
        </div>
      </div>
      {mod && (
        <div className="flex flex-wrap items-center gap-3">
          <Link href={mod.href} className={buttonVariants({ size: "sm", variant: finished ? "outline" : "default" })}>
            {finished ? "Practise again" : mod.done ? "Continue practice" : "Start practice"} <ArrowRight />
          </Link>
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            {finished && <CircleCheck className="size-4 text-success" />}{mod.done} of {mod.total} lessons done
          </span>
        </div>
      )}
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-medium [&::-webkit-details-marker]:hidden">
          See your answers and why <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <ol className="mt-3">{s.answers.map((a, i) => <Review key={i} a={a} />)}</ol>
      </details>
    </li>
  );
}

async function Result({ result, canRetake }: { result: SkillCheckResult; canRetake: boolean }) {
  const mods = await getSkillModules(result.skills);
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Your practice plan, in the order we suggest. From the check you finished on <LocalTime iso={result.submitted_at} />.
      </p>
      <ol className="flex flex-col gap-4">{result.skills.map((s, i) => <Skill key={s.slug} s={s} n={i + 1} mod={mods.get(s.slug)} />)}</ol>
      <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">
        This is a short practice check written by AI Academy. It is not a psychological test and doesn&apos;t measure your
        personality or predict a job.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {canRetake && <Link href="/dashboard/skills?view=check" className={buttonVariants({ variant: "outline", size: "sm" })}>Take the check again</Link>}
        <DeleteButton />
      </div>
    </>
  );
}

export default async function SkillsPage({ searchParams }: PageProps<"/dashboard/skills">) {
  await requireUser("/dashboard/skills");
  const [{ view }, career] = await Promise.all([searchParams, getCareerSkills()]);
  const mine = career.open || career.skills.length ? await getMySkillCheck() : { open: null, result: null };
  const taking = view === "check" || !mine.result;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Soft-skills practice</h1>
        <p className="text-sm text-muted-foreground">
          A short check that puts free practice in the right order for you.{" "}
          <Link href="/careers" className="underline underline-offset-2">Back to career help</Link>
        </p>
      </div>
      {!taking && mine.result ? (
        <Result result={mine.result} canRetake={career.open} />
      ) : !career.open ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">The skill check isn&apos;t open yet. Please check back soon.</CardContent></Card>
      ) : mine.open ? (
        <>
          <p className="text-sm text-muted-foreground">There are no trick questions. Pick what works best at a normal workplace, even if you would have done something else.</p>
          <CheckForm check={mine.open} />
          <div className="border-t border-border pt-6"><DeleteButton /></div>
        </>
      ) : (
        <Consent />
      )}
    </div>
  );
}
