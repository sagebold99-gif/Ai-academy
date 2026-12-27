import "server-only";
import { instantConfig, TUTOR_ROUTE, type InstantConfig } from "@/lib/tutor-instant";
import type { ChatMessage } from "./prompt";
import { MAX_TOKENS } from "./limits";
import { sseText } from "./stream";

// Ada's model calls. They use the same hub key and private route as the instant tutor (TUTOR_HUB_URL,
// TUTOR_HUB_KEY, route hub-private: Groq and Cerebras, no request log, no cache), because people write their own
// words to Ada. Each call is tagged `ada-support` on the hub dashboard's Activity page.

export const ADA_JOB = "ada-support";
/** The whole answer, first piece to last. Groq and Cerebras write 700 tokens in a few seconds. */
const TOTAL_MS = 45_000;

/** Why a call failed: "busy" = the hub is out of calls or every provider is resting; anything else = "failed". */
export class HubError extends Error {
  constructor(readonly kind: "busy" | "failed", message: string) {
    super(message);
  }
}

export function adaHubConfig(env: Record<string, string | undefined> = process.env): InstantConfig | null {
  // ADA_LLM=off turns the model off for Ada alone (help articles still answer).
  if (env.ADA_LLM?.trim().toLowerCase() === "off") return null;
  return instantConfig(env);
}

/**
 * Streams Ada's answer as text pieces. Throws HubError before the first piece when the hub refuses; a stream that
 * breaks later just ends, and the caller keeps what arrived.
 */
export async function* streamAda(cfg: InstantConfig, messages: ChatMessage[], signal?: AbortSignal, doFetch: typeof fetch = fetch, maxTokens: number = MAX_TOKENS.support): AsyncGenerator<string> {
  const timeout = AbortSignal.timeout(TOTAL_MS);
  const res = await doFetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${cfg.key}`,
      "user-agent": "ai-academy-web/1.0",
      "x-hub-job": ADA_JOB,
    },
    body: JSON.stringify({ model: TUTOR_ROUTE, temperature: 0.3, max_tokens: maxTokens, stream: true, messages }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch((e: unknown) => {
    throw new HubError("failed", e instanceof Error && e.name === "TimeoutError" ? "the hub took too long" : "the hub could not be reached");
  });
  // Status only: an error body can echo the request.
  if (res.status === 429 || res.status === 402) throw new HubError("busy", `hub answered HTTP ${res.status}`);
  if (!res.ok || !res.body) throw new HubError("failed", `hub answered HTTP ${res.status}`);

  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    // A hub or provider that ignored `stream` answers with one JSON body.
    const body = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string | null } }[] } | null;
    const text = body?.choices?.[0]?.message?.content;
    if (!text) throw new HubError("failed", "the hub's answer was empty");
    yield text;
    return;
  }
  yield* sseText(res.body);
}

/** One JSON answer from the same private route, not streamed (the ticket draft). Throws HubError. */
export async function askAdaJson(cfg: InstantConfig, job: string, messages: ChatMessage[], signal?: AbortSignal, doFetch: typeof fetch = fetch): Promise<unknown> {
  const timeout = AbortSignal.timeout(20_000);
  const res = await doFetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${cfg.key}`, "user-agent": "ai-academy-web/1.0", "x-hub-job": job },
    body: JSON.stringify({ model: TUTOR_ROUTE, temperature: 0, max_tokens: 1800, response_format: { type: "json_object" }, messages }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch(() => {
    throw new HubError("failed", "the hub could not be reached in time");
  });
  if (!res.ok) throw new HubError(res.status === 429 || res.status === 402 ? "busy" : "failed", `hub answered HTTP ${res.status}`);
  const body = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string | null } }[] } | null;
  const text = body?.choices?.[0]?.message?.content ?? "";
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    throw new HubError("failed", "the hub's answer had no JSON object");
  }
}
