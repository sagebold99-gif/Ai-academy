import type pg from "pg";

export type DraftJob = {
  id: string;
  kind: "notes" | "quiz";
  brief: string | null;
  redo_note: string | null;
  previous_body: string | null;
  lesson_title: string;
  lesson_kind: string;
  module_title: string;
  module_lessons: string[] | null;
  course_title: string;
  course_subtitle: string | null;
  course_level: string;
  course_outcomes: string[] | null;
  lesson_text: string;
  module_text: string;
  attempt: number;
};
export type ContextLesson = { lesson_id: string; title: string; text: string };
export type QuestionJob = { id: string; question: string; course_title: string; lesson_title: string | null; context: ContextLesson[]; attempt: number };
export type QuizQuestion = { prompt: string; options: { id: string; text: string }[]; correct: string[]; explanation: string | null };

/** Everything the learning agents do to the database, through learn.* functions only (stage S4). */
export interface LearnRepo {
  available(): Promise<boolean>;
  pendingWork(): Promise<number>;
  claimDrafts(limit: number): Promise<DraftJob[]>;
  saveDraft(id: string, bodyMd: string | null, questions: QuizQuestion[] | null, model: string): Promise<void>;
  draftFailed(id: string, error: string): Promise<string | null>;
  /**
   * Keeps the claim on drafts that wait in an unfinished LLM hub job (learn.draft_touch, migration 20261226700000), so
   * the next claim doesn't send them again. Missing before that migration: they are then claimed again after 30 minutes.
   */
  touchDrafts?(ids: string[]): Promise<void>;
  claimQuestions(limit: number): Promise<QuestionJob[]>;
  saveAnswer(id: string, answer: string, confident: boolean, sources: string[]): Promise<string | null>;
  questionFailed(id: string, error: string): Promise<string | null>;
  nudges(): Promise<number>;
}

export function pgLearnRepo(pool: pg.Pool): LearnRepo {
  const one = async <T extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => (await pool.query<T>(sql, args)).rows[0] ?? null;
  const all = async <T extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => (await pool.query<T>(sql, args)).rows;
  return {
    async available() {
      return (await one<{ ok: boolean }>("select to_regprocedure('learn.pending_work()') is not null as ok"))?.ok ?? false;
    },
    async pendingWork() {
      return (await one<{ n: number }>("select learn.pending_work() as n"))?.n ?? 0;
    },
    claimDrafts: (limit) => all<DraftJob>("select * from learn.draft_claim($1)", [limit]),
    async saveDraft(id, bodyMd, questions, model) {
      await pool.query("select learn.draft_save($1, $2, $3::jsonb, $4)", [id, bodyMd, questions ? JSON.stringify(questions) : null, model]);
    },
    async draftFailed(id, error) {
      return (await one<{ s: string | null }>("select learn.draft_failed($1, $2) as s", [id, error]))?.s ?? null;
    },
    async touchDrafts(ids) {
      if (!ids.length) return;
      const ok = (await one<{ ok: boolean }>("select to_regprocedure('learn.draft_touch(uuid[])') is not null as ok"))?.ok ?? false;
      if (ok) await pool.query("select learn.draft_touch($1::uuid[])", [ids]);
    },
    claimQuestions: (limit) => all<QuestionJob>("select * from learn.question_claim($1)", [limit]),
    async saveAnswer(id, answer, confident, sources) {
      return (await one<{ s: string | null }>("select learn.question_save($1, $2, $3, $4::uuid[]) as s", [id, answer, confident, sources]))?.s ?? null;
    },
    async questionFailed(id, error) {
      return (await one<{ s: string | null }>("select learn.question_failed($1, $2) as s", [id, error]))?.s ?? null;
    },
    async nudges() {
      return (await one<{ n: number }>("select learn.nudge_run() as n"))?.n ?? 0;
    },
  };
}
