import type { Metadata } from "next";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import { getSkillTotals } from "@/lib/career";
import type { FirstWeekEmail, LearnLesson, LearnSettings, LessonDraft, SignupSourceRow, SuggestSettings, TutorQuestion, WarmLearner } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { AnswerQuestionForm, DecideDraftForm, FirstWeekForm, LearnSettingsForm, LiveRemindersForm, RequestDraftForm, SuggestCardForm, SuggestEmailForm } from "./forms";
import { formatShortDateTime } from "@/lib/locale";

export const metadata: Metadata = { title: "Learning team" };

const OPEN: Record<string, string> = { queued: "Draft asked for", writing: "Being written", review: "Draft waiting below" };

function DraftCard({ d }: { d: LessonDraft }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{d.kind === "quiz" ? "Quiz questions" : "Lesson notes"} for {d.lesson_title}</CardTitle>
        <CardDescription>
          {d.course_title}
          {d.brief ? ` · You asked: ${d.brief}` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {d.kind === "notes" ? (
          <div className="max-h-[32rem] overflow-auto rounded-md border p-4">
            <Markdown>{d.body_md ?? ""}</Markdown>
          </div>
        ) : (
          <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm">
            {(d.questions ?? []).map((q, i) => (
              <li key={i}>
                <p className="font-medium">{q.prompt}</p>
                <ul className="mt-1 flex flex-col gap-0.5">
                  {q.options.map((o) => (
                    <li key={o.id} className={q.correct.includes(o.id) ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}>
                      {q.correct.includes(o.id) ? "✓ " : "· "}
                      {o.text}
                    </li>
                  ))}
                </ul>
                {q.explanation && <p className="mt-1 text-xs text-muted-foreground">{q.explanation}</p>}
              </li>
            ))}
          </ol>
        )}
        <DecideDraftForm draftId={d.id} />
      </CardContent>
    </Card>
  );
}

function QuestionCard({ q }: { q: TutorQuestion }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{q.question}</CardTitle>
        <CardDescription>
          {q.learner_name ?? "A learner"} · {q.course_title}
          {q.lesson_title ? ` · ${q.lesson_title}` : ""} · {formatShortDateTime(q.created_at)}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {q.answer ? (
          <p className="text-xs text-muted-foreground">
            The tutor drafted this answer{q.confident ? "" : ", but wasn't sure"}
            {q.source_titles?.length ? `, from: ${q.source_titles.join(", ")}` : ", without citing a lesson"}. Edit it before sending if needed.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">The tutor couldn&apos;t answer this one. Write the answer yourself or close it.</p>
        )}
        <AnswerQuestionForm questionId={q.id} draft={q.answer} />
      </CardContent>
    </Card>
  );
}

function WarmLearners({ settings, people, sources }: { settings: SuggestSettings | undefined; people: WarmLearner[]; sources: SignupSourceRow[] }) {
  if (!settings) return <p className="text-xs text-muted-foreground">The settings could not be read.</p>;
  return (
    <>
      <SuggestCardForm on={settings.in_app} />
      <SuggestEmailForm settings={settings} />
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">Warm learners now ({settings.warm})</h3>
        {people.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody is warm yet. This fills as learners study and look at paid courses.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {people.map((p) => (
              <li key={p.user_id} className="flex flex-col gap-1 py-3">
                <p className="text-sm font-medium">
                  {p.full_name ?? p.email} <span className="font-normal text-muted-foreground">· {p.email} · {p.score} points</span>
                </p>
                <p className="text-xs text-muted-foreground">{p.reasons.join(". ")}.</p>
                <p className="text-xs text-muted-foreground">
                  {p.course_title ? `Course to suggest: ${p.course_title}.` : "No course to suggest."}{" "}
                  {p.offers_on ? "Asked for suggestions by email." : "Has not asked for emails."}{" "}
                  {p.suggested_at ? `Last emailed ${formatShortDateTime(p.suggested_at)}.` : ""}{" "}
                  {p.source ? `Arrived from ${p.source}.` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
        {settings.warm > people.length && <p className="text-xs text-muted-foreground">Showing the top {people.length}.</p>}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">New accounts by campaign link, last 30 days</h3>
        {sources.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None yet. A sign-up is counted here when the person first arrived through a link that carries utm_source.
          </p>
        ) : (
          <ul className="text-sm">
            {sources.map((r) => (
              <li key={`${r.source}|${r.medium ?? ""}|${r.campaign ?? ""}`}>
                {r.source}{r.medium ? ` / ${r.medium}` : ""}{r.campaign ? ` / ${r.campaign}` : ""}: {r.signups}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

export default async function LearningPage() {
  await requireRole(["admin"], "/admin/learning");
  const supabase = await createClient();
  const [settings, drafts, failed, questions, lessons, live, firstWeek, skills, suggest, warm, sources] = await Promise.all([
    supabase.rpc("learn_admin_settings"),
    supabase.rpc("learn_admin_drafts", { _status: "review", _limit: 20 }),
    supabase.rpc("learn_admin_drafts", { _status: "failed", _limit: 10 }),
    supabase.rpc("learn_admin_questions", { _status: "review", _limit: 30 }),
    supabase.rpc("learn_admin_lessons"),
    // Missing until migration 20261226400000 is applied: the switch then reads as off and the form says so.
    supabase.rpc("learn_admin_live_reminders"),
    // Missing until migration 20261229000000 is applied: the card then says so.
    supabase.rpc("learn_admin_first_week"),
    getSkillTotals(),
    // Missing until migration 20270105000000 is applied: the card then says so.
    supabase.rpc("learn_admin_suggest"),
    supabase.rpc("learn_admin_warm_learners", { _limit: 25 }),
    supabase.rpc("learn_admin_signup_sources", { _days: 30 }),
  ]);
  if (settings.error) {
    throw new Error("Failed to load the learning team");
  }
  // One slow list shouldn't take the whole page down (the 3-day test saw one request hit the 8-second limit).
  const missed = [
    questions.error && "tutor answers",
    (drafts.error || failed.error) && "drafts",
    lessons.error && "the lesson list",
  ].filter(Boolean) as string[];
  const s = ((settings.data ?? []) as LearnSettings[])[0] ?? { tutor_enabled: false, tutor_auto_answer: false, nudge_inactive: false, nudge_certificate: false };
  const draftList = (drafts.data ?? []) as LessonDraft[];
  const failedList = (failed.data ?? []) as LessonDraft[];
  const questionList = (questions.data ?? []) as TutorQuestion[];
  const byCourse = new Map<string, LearnLesson[]>();
  for (const l of (lessons.data ?? []) as LearnLesson[]) byCourse.set(l.course_title, [...(byCourse.get(l.course_title) ?? []), l]);

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Learning team</h1>
        <p className="text-sm text-muted-foreground">
          The course assistant drafts lesson notes and quiz questions you ask for, the tutor answers learners from your course text,
          and reminders keep learners going. Nothing reaches a lesson or a learner until you accept it, unless you switch that on below.
        </p>
        {missed.length > 0 && (
          <p role="status" className="mt-2 rounded-md border border-border px-3 py-2 text-sm text-destructive">
            Some parts didn&apos;t load in time: {missed.join(", ")}. Reload the page to try again.
          </p>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Settings</CardTitle>
          <CardDescription>All of these start switched off.</CardDescription>
        </CardHeader>
        <CardContent>
          <LearnSettingsForm settings={s} />
          <div className="mt-4 border-t border-border pt-4">
            {live.error ? (
              <p className="text-xs text-muted-foreground">Live class reminders appear here once their database update is applied.</p>
            ) : (
              <LiveRemindersForm on={live.data === true} />
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">First-week emails</CardTitle>
          <CardDescription>
            Three emails to someone who joins their first course, each sent once. Every reminder has a link to stop them.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {firstWeek.error ? (
            <p className="text-xs text-muted-foreground">These appear here once their database update is applied.</p>
          ) : (
            ((firstWeek.data ?? []) as FirstWeekEmail[]).map((e) => <FirstWeekForm key={e.key} email={e} />)
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Warm learners and course suggestions</CardTitle>
          <CardDescription>
            Learners who finished the free course, study often, or keep opening a paid course or its checkout score points; five or
            more is warm. Both nudges start off. The email goes only to learners who asked for suggestions.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {suggest.error || warm.error || sources.error ? (
            <p className="text-xs text-muted-foreground">This appears here once its database update is applied.</p>
          ) : (
            <WarmLearners settings={((suggest.data ?? []) as SuggestSettings[])[0]} people={(warm.data ?? []) as WarmLearner[]} sources={(sources.data ?? []) as SignupSourceRow[]} />
          )}
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Tutor answers to check ({questionList.length})</h2>
        {questionList.length === 0 ? (
          <p className="text-sm text-muted-foreground">No questions wait for you.</p>
        ) : (
          questionList.map((q) => <QuestionCard key={q.id} q={q} />)
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Drafts to review ({draftList.length})</h2>
        {draftList.length === 0 ? (
          <p className="text-sm text-muted-foreground">No drafts wait for you. Ask for one from the lesson list below.</p>
        ) : (
          draftList.map((d) => <DraftCard key={d.id} d={d} />)
        )}
        {failedList.length > 0 && (
          <p className="text-sm text-destructive">
            {failedList.length === 1 ? "1 draft" : `${failedList.length} drafts`} failed after 3 tries:{" "}
            {failedList.map((d) => d.lesson_title).join(", ")}. Ask again, perhaps with a clearer brief.
          </p>
        )}
      </section>

      {skills && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Soft-skills check</h2>
          {skills.enough ? (
            <ul className="text-sm">
              {skills.skills.map((k) => <li key={k.title}>{k.title}: {k.average} of 8 points on average, {k.people} people</li>)}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Totals appear once 10 people have finished the check. Single results are never shown here.</p>
          )}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Ask for a draft</h2>
        {lessons.error ? (
          <p className="text-sm text-muted-foreground">The lesson list didn&apos;t load in time. Reload the page to try again.</p>
        ) : (
          byCourse.size === 0 && <p className="text-sm text-muted-foreground">Add a course with lessons first.</p>
        )}
        {[...byCourse.entries()].map(([course, rows]) => (
          <Card key={course}>
            <CardHeader>
              <CardTitle className="text-base">{course}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col divide-y">
              {rows.map((l) => {
                const kind = l.lesson_kind === "quiz" ? "quiz" : "notes";
                return (
                  <div key={l.lesson_id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{l.lesson_title}</p>
                      <p className="text-xs text-muted-foreground">
                        {l.module_title} · {kind === "quiz" ? `${l.quiz_questions} ${l.quiz_questions === 1 ? "question" : "questions"}` : l.has_text ? "has notes" : "no notes yet"}
                      </p>
                    </div>
                    {l.open_draft ? <Badge variant="secondary">{OPEN[l.open_draft] ?? l.open_draft}</Badge> : <RequestDraftForm lessonId={l.lesson_id} kind={kind} />}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </section>
    </>
  );
}
