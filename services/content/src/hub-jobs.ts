import { onHubDashboard, withoutTrailingSlashes, type LlmOptions } from "./llm.js";

/**
 * Background jobs on the LLM hub dashboard (rushipanchal2/LLM-hub, docs/jobs.md). The content worker hands the hub a
 * batch of chat calls in one request and collects the answers later, so a GitHub Actions run no longer waits while
 * the hub works through rate limits and fallbacks. Only on the dashboard with a hubk_ key; never for hub-private
 * (the hub refuses it, because a job keeps each request until it runs).
 */

export type HubJobCall = {
  ref: string | null;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  content: string | null;
  error: string | null;
};
export type HubJob = {
  id: string;
  name: string | null;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  total: number;
  done: number;
  failed: number;
  waiting: number;
  calls?: HubJobCall[];
};
/** temperature: this call's own, over the job's (the hub takes per-call params). */
export type NewJobCall = { ref: string; system: string; user: string; temperature?: number };

const FINISHED = new Set(["done", "failed", "cancelled"]);
export const jobFinished = (job: Pick<HubJob, "status">): boolean => FINISHED.has(job.status);

/** Jobs run only through the dashboard (hubk_ key), without the Google-signed private hub, and never on hub-private. */
export const canUseJobs = (llm: LlmOptions | null): llm is LlmOptions =>
  Boolean(llm && onHubDashboard(llm) && !llm.idToken && !llm.model.replace(/^dynamic\//, "").startsWith("hub-private"));

export type HubJobsClient = {
  submit(name: string, calls: NewJobCall[], temperature: number): Promise<HubJob>;
  list(): Promise<HubJob[]>;
  /** withCalls false: progress only, without the answers. */
  get(id: string, withCalls?: boolean): Promise<HubJob>;
  remove(id: string): Promise<void>;
};

export function hubJobs(llm: LlmOptions): HubJobsClient {
  const doFetch = llm.fetchImpl ?? fetch;
  const base = `${withoutTrailingSlashes(llm.baseUrl)}/jobs`;
  const call = async (method: string, url: string, body?: unknown): Promise<unknown> => {
    const res = await doFetch(url, {
      method,
      headers: {
        authorization: `Bearer ${llm.apiKey}`,
        "user-agent": "ai-academy-content/1.0",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(Math.min(llm.timeoutMs, 60_000)),
    });
    // Status and the hub's own error code only: never the body, which could echo request text.
    if (!res.ok) {
      let code = "";
      try {
        const e = (await res.json()) as { error?: { code?: unknown } };
        if (typeof e.error?.code === "string") code = ` (${e.error.code.slice(0, 40)})`;
      } catch {
        // no JSON body
      }
      throw new Error(`LLM hub jobs answered HTTP ${res.status}${code}`);
    }
    return res.json();
  };
  return {
    async submit(name, calls, temperature) {
      return (await call("POST", base, {
        name,
        model: llm.model.replace(/^dynamic\//, ""),
        params: {
          temperature,
          ...(llm.seed !== undefined ? { seed: llm.seed } : {}),
          response_format: { type: "json_object" },
        },
        ...(llm.cache ? { cache_ttl: 3600 } : {}),
        calls: calls.map((c) => ({
          ref: c.ref,
          ...(c.temperature !== undefined ? { params: { temperature: c.temperature } } : {}),
          messages: [
            { role: "system", content: c.system },
            { role: "user", content: c.user },
          ],
        })),
      })) as HubJob;
    },
    async list() {
      return ((await call("GET", base)) as { data?: HubJob[] }).data ?? [];
    },
    async get(id, withCalls = true) {
      return (await call("GET", `${base}/${encodeURIComponent(id)}${withCalls ? "" : "?calls=0"}`)) as HubJob;
    },
    async remove(id) {
      await call("DELETE", `${base}/${encodeURIComponent(id)}`);
    },
  };
}

/** Waits until a job has finished or maxMs has passed, checking progress every stepMs. Returns the last progress read. */
export async function waitForJob(
  client: HubJobsClient, id: string, maxMs: number,
  opts: { stepMs?: number; sleep?: (ms: number) => Promise<void>; now?: () => number } = {},
): Promise<HubJob> {
  const stepMs = opts.stepMs ?? 15_000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const until = now() + maxMs;
  let job = await client.get(id, false);
  while (!jobFinished(job) && now() + stepMs <= until) {
    await sleep(stepMs);
    job = await client.get(id, false);
  }
  return job;
}
