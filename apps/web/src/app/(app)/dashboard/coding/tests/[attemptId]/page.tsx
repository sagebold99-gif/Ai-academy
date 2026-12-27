import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { ArrowLeft } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { requireUser } from "@/lib/auth/dal";
import { markAnswers } from "@/lib/coding/mark";
import { createClient } from "@/lib/supabase/server";
import { AttemptRunner } from "./attempt-runner";

export const metadata: Metadata = { title: "Coding test" };

/** An answer still waiting after this long was missed or paused, so opening the page has another go. */
const MISSED_MS = 30_000;

export default async function CodingAttemptPage({ params }: PageProps<"/dashboard/coding/tests/[attemptId]">) {
  const { attemptId } = await params;
  await requireUser(`/dashboard/coding/tests/${attemptId}`);
  if (!/^[0-9a-f-]{36}$/i.test(attemptId)) notFound();
  const { data: view, error } = await (await createClient()).rpc("coding_attempt_view", { _attempt: attemptId });
  if (error || !view) notFound();

  const now = new Date(view.server_now).getTime();
  const missed = view.questions.flatMap((q) => q.answers).find((a) => a.status === "waiting" && now - new Date(a.created_at).getTime() > MISSED_MS);
  if (missed && !view.marking_paused) after(() => markAnswers({ submission: missed.id }));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/dashboard/coding/tests" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Coding tests</Link>
        <h1 className="text-2xl font-semibold tracking-tight">{view.title}</h1>
        <p className="text-sm text-muted-foreground">Attempt {view.attempt_no} of {view.max_attempts} · pass mark {view.pass_pct}% · practice only, it doesn&apos;t count toward a certificate</p>
      </div>
      <AttemptRunner view={view} prompts={Object.fromEntries(view.questions.map((q) => [q.id, <Markdown key={q.id}>{q.prompt_md}</Markdown>]))} />
    </div>
  );
}
