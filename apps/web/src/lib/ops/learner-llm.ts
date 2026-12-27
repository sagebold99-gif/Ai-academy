import "server-only";
import type { LlmOptions } from "@academy/content/learner-work";
import { instantConfig } from "@/lib/tutor-instant";

const MODEL_TIMEOUT_MS = 25_000;

/** Learners' work uses the academy's learner key (TUTOR_HUB_KEY), never the content jobs' key. */
export function learnerLlm(): LlmOptions | null {
  const hub = instantConfig();
  return hub && { baseUrl: hub.baseUrl, apiKey: hub.key, model: "hub-private", privateGateway: "llm-hub-private", timeoutMs: MODEL_TIMEOUT_MS };
}
