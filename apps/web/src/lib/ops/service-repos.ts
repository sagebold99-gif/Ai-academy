import "server-only";
import type { HelpTestRepo, LearnRepo, MailRepo, OpsRepo, TaskRepo } from "@academy/content/learner-work";
import type { serviceDb } from "@/lib/supabase/service";
import type { Json } from "@/lib/database.types";

type Db = NonNullable<ReturnType<typeof serviceDb>>;

/** The data of one call, or an error that names the function only (database messages can quote what people wrote). */
async function ok<T>(name: string, call: PromiseLike<{ data: unknown; error: { code?: string } | null }>): Promise<T> {
  const { data, error } = await call;
  if (error) throw new Error(`${name} failed (${error.code || "no answer"})`);
  return data as T;
}
const notHere = (what: string) => async (): Promise<never> => {
  throw new Error(`${what} runs in the GitHub worker, not in the website`);
};

/** The agents' database access through the ops_svc_* functions, which only allow the agents that run here. */
export function serviceTaskRepo(db: Db): TaskRepo {
  return {
    available: async () => true,
    claim: (agent, limit) => ok("task claim", db.rpc("ops_svc_task_claim", { _agent: agent, _limit: limit })),
    context: (task) => ok("task context", db.rpc("ops_svc_task_context", { _task: task })),
    finish: async (task, r) =>
      (await ok<number[] | null>("task finish", db.rpc("ops_svc_task_finish", {
        _task: task, _output: r.output as Json, _handoffs: (r.handoffs ?? []) as Json, _memory: (r.memory ?? []) as Json,
      }))) ?? [],
    fail: (task, error) => ok("task fail", db.rpc("ops_svc_task_fail", { _task: task, _error: error })),
    // False until migration 20270110000000 is applied: the help desk then works as before.
    office: async () => {
      const { data, error } = await db.rpc("ops_svc_office_ready");
      return !error && data === true;
    },
    facts: (task) => ok("answer facts", db.rpc("ops_svc_answer_facts", { _task: task })),
    pending: notHere("pending"),
    audit: notHere("the audit"),
  };
}

export function serviceLearnRepo(db: Db): LearnRepo {
  return {
    available: async () => true,
    claimQuestions: (limit) => ok("question claim", db.rpc("ops_svc_question_claim", { _limit: limit })),
    saveAnswer: (id, answer, confident, sources) =>
      ok("question save", db.rpc("ops_svc_question_save", { _id: id, _answer: answer, _confident: confident, _sources: sources })),
    questionFailed: (id, error) => ok("question failed", db.rpc("ops_svc_question_failed", { _id: id, _error: error })),
    pendingWork: notHere("pending work"),
    claimDrafts: notHere("course drafting"),
    saveDraft: notHere("course drafting"),
    draftFailed: notHere("course drafting"),
    nudges: notHere("reminders"),
  };
}

export function serviceOpsRepo(db: Db): OpsRepo {
  return {
    available: async () => true,
    start: (agent, job) => ok("run start", db.rpc("ops_svc_run_start", { _agent: agent, _job: job })),
    finish: async (run, good, items, error) => {
      await ok("run finish", db.rpc("ops_svc_run_finish", { _run: run, _ok: good, _items: items, _error: error }));
    },
    sendDigest: notHere("the digest"),
    planWeek: notHere("planning"),
  };
}

/** The help desk's test set. Missing until migration 20261228000000 is applied: then there is nothing to run. */
export function serviceHelpTestRepo(db: Db): HelpTestRepo {
  return {
    current: async () => {
      const { data, error } = await db.rpc("ops_svc_help_test");
      return error ? null : (data as { id: number; left: number; done: string[] } | null);
    },
    save: (r) =>
      ok("help test save", db.rpc("ops_svc_help_test_save", {
        _test: r.test, _total: r.total, _prompts: r.prompts, _models: r.models, _key: r.key, _kind: r.kind, _request: r.request,
        _reply: r.reply, _sendable: r.sendable, _wrong: r.wrong,
      })),
  };
}

/** The mailbox (docs/automation/operations.md). Before migration 20270110000000 there is never a turn, so nothing is read. */
export function serviceMailRepo(db: Db): MailRepo {
  return {
    turn: async () => {
      const { data, error } = await db.rpc("ops_svc_mail_turn");
      return error ? null : (data as { since: string } | null);
    },
    unseen: async (ids) => (await ok<string[] | null>("mail new", db.rpc("ops_svc_mail_new", { _ids: ids }))) ?? [],
    receive: (mail) => ok("mail receive", db.rpc("ops_svc_mail_receive", { _mail: mail as unknown as Json })),
    result: async (good, error) => {
      await ok("mail result", db.rpc("ops_svc_mail_result", { _ok: good, _error: error }));
    },
  };
}
