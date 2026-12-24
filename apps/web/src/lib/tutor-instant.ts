import "server-only";
import { buildTutorMessage, groundedSources, TUTOR_SYSTEM, tutorSchema, type TutorContextLesson } from "@academy/shared/tutor";
import { serviceDb } from "@/lib/supabase/service";

// Instant tutor (docs/automation/instant-tutor.md): right after a learner asks, the server answers through the LLM
// hub's private route (Groq and Cerebras, no logs, no cache) and saves the answer like the hourly worker does.
// Anything that goes wrong leaves the question for the worker, so the learner is never worse off than before.
// It is off unless all three server settings are present: SUPABASE_SECRET_KEY, TUTOR_HUB_URL, TUTOR_HUB_KEY.

/**
 * Instant answers per learner a day. 10 = every question a learner may ask (learn_ask allows 10 a day, and
 * learn_instant_claim caps this at 10), so no question waits for the worker unless the hub call fails.
 * Was 3 until 2026-12-25 (Rishi: "dont delay llm calls, utilise as required").
 */
export const INSTANT_PER_DAY = 10;
/** The only route learners' words may use. */
export const TUTOR_ROUTE = "hub-private";
const TIMEOUT_MS = 25_000;

export type InstantConfig = { baseUrl: string; key: string };

/** The hub settings, or null when the instant tutor is off or the settings are unsafe (not https, not a dashboard key). */
export function instantConfig(env: Record<string, string | undefined> = process.env): InstantConfig | null {
  const baseUrl = env.TUTOR_HUB_URL?.trim().replace(/\/+$/, "");
  const key = env.TUTOR_HUB_KEY?.trim();
  if (!baseUrl || !key) return null;
  // Only the hub dashboard's app keys: the dashboard checks the app's limit and keeps no prompt text.
  if (!key.startsWith("hubk_")) return null;
  try {
    if (new URL(baseUrl).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { baseUrl, key };
}

type Claimed = { id: string; question: string; course_title: string; lesson_title: string | null; context: TutorContextLesson[] | null };

/** Pulls the first JSON object out of a model reply (some models wrap it in prose or code fences). */
function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("model reply has no JSON object");
  return JSON.parse(text.slice(start, end + 1));
}

/** One call to the hub's private route. Exported for tests. */
export async function askHub(cfg: InstantConfig, q: Claimed, doFetch: typeof fetch = fetch) {
  const res = await doFetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${cfg.key}`,
      "user-agent": "ai-academy-web/1.0",
      "x-hub-job": "tutor-instant",
    },
    body: JSON.stringify({
      model: TUTOR_ROUTE,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: TUTOR_SYSTEM },
        { role: "user", content: buildTutorMessage(q) },
      ],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Status only: error bodies can echo the request.
  if (!res.ok) throw new Error(`tutor model answered HTTP ${res.status}`);
  const body = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new Error("tutor model reply was empty");
  const reply = tutorSchema.parse(extractJson(content));
  const sources = groundedSources(reply, q.context);
  // An answer that cites no lesson isn't grounded, so it goes to review.
  return { answer: reply.answer, confident: reply.confident && sources.length > 0, sources };
}

export type InstantResult = "answered" | "review" | "queued";

/**
 * Tries to answer one question the learner just asked. Returns "answered" (the learner can read it now), "review"
 * (a person checks it first) or "queued" (instant tutor off, daily limit reached, or the call failed: the worker
 * answers it later). Never throws.
 */
export async function answerNow(questionId: string, doFetch: typeof fetch = fetch): Promise<InstantResult> {
  const cfg = instantConfig();
  const db = serviceDb();
  if (!cfg || !db) return "queued";
  const claim = await db.rpc("learn_instant_claim", { _id: questionId, _daily: INSTANT_PER_DAY });
  const q = (claim.data as Claimed[] | null)?.[0];
  if (claim.error || !q) return "queued";
  try {
    const { answer, confident, sources } = await askHub(cfg, q, doFetch);
    const saved = await db.rpc("learn_instant_save", { _id: q.id, _answer: answer, _confident: confident, _sources: sources });
    if (saved.error) throw new Error("saving the answer failed");
    return saved.data === "answered" ? "answered" : saved.data === "review" ? "review" : "queued";
  } catch (e) {
    const msg = e instanceof Error ? e.message : "tutor failed";
    await db.rpc("learn_instant_failed", { _id: q.id, _error: msg.slice(0, 300) });
    return "queued";
  }
}
