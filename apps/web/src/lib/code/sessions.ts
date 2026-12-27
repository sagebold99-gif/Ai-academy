import type { LanguageId } from "@/lib/code/languages";
import { jsSession } from "@/lib/code/js-runner";
import type { WorkerSession } from "@/lib/code/session";
import { sqlSession } from "@/lib/code/sql-runner";
import { pythonSession } from "@/lib/python/runner";

/** The page's session for a language (browser only). Python and SQL keep their state between runs; JS and TS don't. */
export function sessionFor(lang: LanguageId): WorkerSession {
  if (lang === "python") return pythonSession();
  if (lang === "sql") return sqlSession();
  return jsSession(lang);
}
