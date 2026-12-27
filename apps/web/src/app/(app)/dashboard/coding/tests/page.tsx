import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { language } from "@/lib/code/languages";
import type { CodingTestSummary } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { startCodingTest } from "./actions";

export const metadata: Metadata = { title: "Coding tests" };

function Test({ test }: { test: CodingTestSummary }) {
  const live = test.attempts.find((a) => a.live);
  const left = test.max_attempts - test.attempts.length;
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{test.title}</CardTitle>
          {test.status === "trial" && <Badge variant="secondary">Trial, staff only</Badge>}
        </div>
        <CardDescription>
          {test.questions} question{test.questions === 1 ? "" : "s"} · {test.minutes} minutes · {test.languages.map((l) => language(l).label).join(", ")} · pass mark {test.pass_pct}%
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {test.description && <p className="text-sm">{test.description}</p>}
        {test.attempts.length > 0 && (
          <ul className="flex flex-col gap-2 text-sm">
            {test.attempts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                <Link href={`/dashboard/coding/tests/${a.id}`} className="text-primary hover:underline">Attempt {a.attempt_no}</Link>
                <span className="text-muted-foreground"><LocalTime iso={a.started_at} /></span>
                <span className="tabular-nums">{a.live ? "In progress" : a.waiting ? `${a.pct}% so far, still marking` : `${a.pct}%`}</span>
              </li>
            ))}
          </ul>
        )}
        {live ? (
          <Link href={`/dashboard/coding/tests/${live.id}`} className={buttonVariants({ className: "w-fit" })}>Carry on</Link>
        ) : test.status === "draft" ? (
          <p className="text-sm text-muted-foreground">This test is closed. Your results stay here.</p>
        ) : left > 0 ? (
          <ActionButton action={startCodingTest} fields={{ testId: test.id }} pendingText="Starting…" className="items-start"
            confirm={`Start now? You have ${test.minutes} minutes, and the clock keeps running if you leave the page.`}>
            {test.attempts.length ? `Start again (${left} left)` : "Start the test"}
          </ActionButton>
        ) : (
          <p className="text-sm text-muted-foreground">You&apos;ve used every attempt.</p>
        )}
      </CardContent>
    </Card>
  );
}

export default async function CodingTestsPage() {
  await requireUser("/dashboard/coding/tests");
  const { data } = await (await createClient()).rpc("coding_tests_mine");
  const tests = data ?? [];
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/dashboard/coding" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Coding profile</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Coding tests</h1>
        <p className="text-sm text-muted-foreground">
          Write code against the clock, like an interview. Hidden tests mark each answer, and you can improve it until the time is up.
          This is practice: it doesn&apos;t count toward a course or a certificate.
        </p>
      </div>
      {tests.length ? tests.map((t) => <Test key={t.id} test={t} />) : (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">
          No coding tests are open yet. Meanwhile, the <Link href="/practice" className="text-primary hover:underline">practice list</Link> has free problems.
        </CardContent></Card>
      )}
    </div>
  );
}
