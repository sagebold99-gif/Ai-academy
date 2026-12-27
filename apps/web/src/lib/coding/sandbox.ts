import "server-only";
import type { LanguageId } from "@/lib/code/languages";
import { markOutput, runFiles, runLimitMs, type Marked } from "@/lib/coding/marking";
import type { CodingTestCase } from "@/lib/database.types";

/**
 * Runs one answer in its own Vercel Sandbox: a small virtual machine with no internet and none of our keys, deleted
 * as soon as the answer is marked. The learner's code never runs on the website's server.
 */

/** Next to the website's functions and the database, so each call is quick. */
const REGION = "bom1";
const DIR = "/tmp/answer";

/** Our side couldn't start a sandbox. The answer keeps its turn and marking waits `pauseMinutes`. */
export class MarkingPaused extends Error {
  pauseMinutes: number;
  constructor(message: string, pauseMinutes: number) {
    super(message);
    this.pauseMinutes = pauseMinutes;
  }
}

/**
 * True on Vercel, which gives its own server code a key for the project's sandboxes with each request. The VERCEL
 * variable depends on a project setting, so the request context that carries the key counts too.
 */
export const sandboxReady = () => !!process.env.VERCEL || Symbol.for("@vercel/request-context") in globalThis;

/** How long to wait after a refusal. The free monthly allowance answers 402; too many at once answers 429. */
export function pauseFor(status: number | undefined): { minutes: number; why: string } {
  if (status === 402) return { minutes: 360, why: "This month's free sandbox allowance on Vercel is used up" };
  if (status === 429) return { minutes: 2, why: "Too many sandboxes at once" };
  if (status === 401 || status === 403) return { minutes: 60, why: "Vercel refused the sandbox: check that Secure Backend Access (OIDC) is on for the project" };
  return { minutes: 5, why: status ? `Vercel Sandbox answered ${status}` : "Vercel Sandbox didn't answer" };
}

export async function runInSandbox(language: LanguageId, code: string, tests: CodingTestCase[]): Promise<Marked> {
  const { Sandbox, APIError } = await import("@vercel/sandbox");
  const limit = runLimitMs(tests.length);
  let sandbox: Awaited<ReturnType<typeof Sandbox.create>>;
  try {
    sandbox = await Sandbox.create({
      region: REGION, resources: { vcpus: 1 }, timeout: limit + 30_000, networkPolicy: "deny-all", persistent: false,
      signal: AbortSignal.timeout(45_000),
    });
  } catch (e) {
    // Without a key from Vercel the client fails before it calls anyone; that's the same problem as a refusal.
    const noKey = e instanceof Error && ["VercelOidcContextError", "LocalOidcContextError"].includes(e.name);
    const { minutes, why } = pauseFor(e instanceof APIError ? e.response.status : noKey ? 401 : undefined);
    throw new MarkingPaused(why, minutes);
  }
  try {
    await sandbox.writeFiles(runFiles(language, code, tests).map((f) => ({ ...f, path: `${DIR}/${f.path}` })));
    const done = await sandbox.runCommand({ cmd: "bash", args: ["run.sh"], cwd: DIR, timeoutMs: limit });
    return markOutput(await done.stdout(), tests);
  } finally {
    // The sandbox also ends by itself at its timeout.
    await sandbox.delete().catch(() => {});
  }
}
