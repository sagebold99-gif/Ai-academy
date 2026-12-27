import type { LanguageId } from "@/lib/code/languages";
import { jsSession } from "@/lib/code/js-runner";
import { pgSession } from "@/lib/code/pg-runner";
import type { WorkerSession } from "@/lib/code/session";
import { sqlSession } from "@/lib/code/sql-runner";
import { pythonSession } from "@/lib/python/runner";

/** The page's session for a language (browser only). Python, SQL and PostgreSQL keep their state between runs; JS and TS don't. */
export function sessionFor(lang: LanguageId): WorkerSession {
  if (lang === "python") return pythonSession();
  if (lang === "sql") return sqlSession();
  if (lang === "postgres") return pgSession();
  return jsSession(lang);
}
