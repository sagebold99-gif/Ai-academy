import { z } from "zod";
import { getSessionUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { fallbackAnswer, lessonBusy, type FallbackReason } from "@/lib/ada/fallback";
import { adaHubConfig, HubError, streamAda } from "@/lib/ada/hub";
import { needsPerson, toolsFor } from "@/lib/ada/intents";
import { aboutTheirRecords, aboutTheSite, lessonPath, loadLesson, TRIES_BEFORE_HELP_DESK } from "@/lib/ada/lesson";
import { ADA_BURST, ADA_BURST_BUCKET, ADA_DAY_BUCKET, audienceFor, dailyLimit, MAX_TOKENS, tutorHourLimit } from "@/lib/ada/limits";
import { retryAfterSeconds, tryAgainIn } from "@/lib/limit-text";
import { buildAdaMessages, handoffDraft } from "@/lib/ada/prompt";
import { searchHelp, tokens } from "@/lib/ada/search";
import { markerFilter } from "@/lib/ada/stream";
import { runTools, type AdaDb } from "@/lib/ada/tools";
import { resourceKinds } from "@/lib/learn-more";
import { ADA_MAX_INPUT, ADA_MAX_TURNS, type AdaAudience, type AdaEvent, type AdaStatus } from "@/lib/ada/types";

// Ada, the floating support assistant (docs/ada.md). GET: what the panel needs when it opens. POST: one answer,
// streamed as newline-delimited JSON events (lib/ada/types.ts, AdaEvent).

const NO_STORE = { "Cache-Control": "private, no-store" };

/** True when the owner's AI switch (Admin > Agent team, the tutor) is on. Off or unreadable: no model calls. */
async function ownerSwitchOn(db: AdaDb): Promise<boolean> {
  const { data, error } = await db.rpc("learn_tutor_enabled");
  return !error && data === true;
}

/** False when the person is over a limit. Fails open, like every other limit on the site. */
async function withinLimits(db: AdaDb, audience: AdaAudience): Promise<"ok" | "burst" | "hour" | "day"> {
  const burst = await db.rpc("check_rate_limit", { _bucket: ADA_BURST_BUCKET, _max: ADA_BURST.max, _window_seconds: ADA_BURST.windowSeconds });
  if (!burst.error && burst.data === false) return "burst";
  const h = tutorHourLimit();
  const hour = await db.rpc("check_rate_limit", { _bucket: h.bucket, _max: h.max, _window_seconds: h.windowSeconds });
  if (!hour.error && hour.data === false) return "hour";
  const day = await db.rpc("check_rate_limit", { _bucket: ADA_DAY_BUCKET, _max: dailyLimit(audience), _window_seconds: 86_400 });
  if (!day.error && day.data === false) return "day";
  return "ok";
}

export async function GET() {
  const user = await getSessionUser();
  const audience = audienceFor(user && !user.profile.is_suspended ? user.roles : null);
  let llm = false;
  if (user && audience !== "visitor" && adaHubConfig()) llm = await ownerSwitchOn(await createClient());
  const firstName = user?.profile.full_name?.replace(/^\[test\]\s*/i, "").split(/\s+/)[0] || null;
  const status: AdaStatus = { audience, firstName, llm };
  return Response.json(status, { headers: NO_STORE });
}

const bodySchema = z.object({
  message: z.string().trim().min(1).max(ADA_MAX_INPUT),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(ADA_MAX_TURNS).default([]),
  // The page the person is on: a same-site path, only used as context for the answer.
  page: z.string().max(200).regex(/^\/[^\s]*$/).nullable().default(null),
});

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  const { message, history, page } = parsed.data;

  const user = await getSessionUser();
  if (user?.profile.is_suspended) return Response.json({ error: "suspended" }, { status: 403, headers: NO_STORE });
  const audience = audienceFor(user ? user.roles : null);

  // A short follow-up ("and how long?") searches with the question before it.
  const lastUser = [...history].reverse().find((t) => t.role === "user")?.content ?? "";
  const query = tokens(message).length < 3 ? `${lastUser} ${message}` : message;
  const articles = searchHelp(query, audience, 3);
  const sources = articles.map((a) => ({ id: a.id, title: a.title, href: a.href }));
  // On a lesson page "error", "bug" or "human" is usually the lesson's subject, so only site words count there.
  const onLesson = lessonPath(page) !== null;
  const personHint = onLesson ? aboutTheSite(message) : needsPerson(message);
  const handoff = user && personHint ? handoffDraft(message, history, page) : null;

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AdaEvent) => {
        try { controller.enqueue(enc.encode(`${JSON.stringify(e)}\n`)); } catch { /* the person closed the panel */ }
      };
      const answerFromArticles = (reason: FallbackReason) => {
        send({ type: "sources", sources });
        send({ type: "delta", text: fallbackAnswer(articles, audience, reason) });
        if (handoff) send({ type: "handoff", handoff });
        send({ type: "done" });
      };
      try {
        if (!user) return answerFromArticles("visitor");
        const db = await createClient();
        const cfg = adaHubConfig();
        if (!cfg || !(await ownerSwitchOn(db))) return answerFromArticles("off");

        const limit = await withinLimits(db, audience);
        if (limit !== "ok") {
          send({
            type: "error",
            message: limit === "burst"
              ? "That's a lot of messages in a minute. Please wait a moment and ask again."
              : limit === "hour"
              ? `That's the most questions for this hour. ${tryAgainIn(retryAfterSeconds(3600))} A person can still help through a help request.`
              : "You've reached today's limit for chatting with Ada. It resets at 5:30 AM IST. A person can still help through a help request.",
            handoff: handoffDraft(message, history, page),
          });
          return;
        }

        const lesson = await loadLesson(db, page, message);
        // No row before migration 20270108000000 or before they pick one.
        const style = lesson ? await db.rpc("learn_my_style") : null;

        // With a lesson open, "lesson" or "quiz" in the question is about the subject, not their records.
        const teaching = lesson !== null && !personHint && !aboutTheirRecords(message);
        const tools = teaching ? [] : toolsFor(query, audience);
        if (tools.length) send({ type: "tools", used: tools });
        const results = await runTools({ db, userId: user.id, audience }, tools);
        send({ type: "sources", sources: teaching ? [] : sources });

        const firstName = user.profile.full_name?.replace(/^\[test\]\s*/i, "").split(/\s+/)[0] || null;
        const messages = buildAdaMessages({ question: message, history, audience, firstName, page, articles, tools: results, personHint, lesson, style: style?.error ? null : style?.data ?? null });
        const filter = markerFilter();
        let wrote = false;
        try {
          for await (const piece of streamAda(cfg, messages, req.signal, undefined, lesson ? MAX_TOKENS.lesson : MAX_TOKENS.support)) {
            const text = filter.push(piece);
            if (text) { wrote = true; send({ type: "delta", text }); }
          }
        } catch (e) {
          if (wrote) throw e;
          const kind = e instanceof HubError ? e.kind : "failed";
          console.warn(`ada: model call ${kind}`);
          send({ type: "delta", text: lesson && teaching ? lessonBusy(lesson.title) : fallbackAnswer(articles, audience, kind) });
          send({ type: "handoff", handoff: handoff ?? handoffDraft(message, history, page) });
          send({ type: "done" });
          return;
        }
        const rest = filter.end();
        if (rest) send({ type: "delta", text: rest });
        // Ada explains lessons herself. The help desk is offered only once she has tried and still asks for it.
        const tried = history.filter((t) => t.role === "user").length >= TRIES_BEFORE_HELP_DESK;
        if (handoff || (filter.found && (!teaching || tried))) send({ type: "handoff", handoff: handoff ?? handoffDraft(message, history, page) });
        if (lesson && teaching && !style?.error) send({ type: "learn", learn: { lessonId: lesson.id, kinds: resourceKinds() } });
        send({ type: "done" });
      } catch {
        // Mid-answer failure: keep what was written and say so. Never echo the error itself.
        send({ type: "error", message: "Ada stopped part-way. Please ask again." });
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });

  return new Response(stream, { headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" } });
}
