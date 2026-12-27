import "server-only";
import { after } from "next/server";
import { z } from "zod";
import { probePrivateRoute, runLearnerWork, runMailIntake } from "@academy/content/learner-work";
import { verifyRequest, SIGNATURE_HEADER } from "@academy/shared/service-auth";
import { markAnswers } from "@/lib/coding/mark";
import { publicEnv } from "@/lib/env";
import { serviceDb } from "@/lib/supabase/service";
import { webOptions } from "@/lib/learn-more";
import { learnerLlm } from "./learner-llm";
import { deskTurn } from "./telegram";
import { serviceHelpTestRepo, serviceLearnRepo, serviceMailRepo, serviceOpsRepo, serviceTaskRepo } from "./service-repos";
import { zohoConfig } from "./zoho-config";

/**
 * The website's side of the operations clock (docs/automation/clock-and-health.md). The clock Worker calls it about
 * every 2 minutes; each request is signed with OPS_CLOCK_SECRET. Repeating a request is harmless: jobs, tasks and
 * questions are all claimed in the database, so a replay inside the 5-minute window finds nothing left to claim.
 */
export const CLOCK_PATH = "/api/ops/run";

const command = z.discriminatedUnion("job", [
  z.strictObject({ job: z.literal("tick"), dispatch: z.boolean(), alert: z.boolean() }),
  z.strictObject({ job: z.literal("undo"), keys: z.array(z.string().max(40)).min(1).max(50), error: z.string().max(300) }),
  z.strictObject({ job: z.literal("work") }),
  z.strictObject({ job: z.literal("probe") }),
]);

/** Tasks per agent in one call, and when to stop starting agents: together they keep a call under maxDuration. */
const PER_AGENT = 2;
const BUDGET_MS = 150_000;

const log = (m: string) => console.log(`[ops] ${m}`);

export async function handleClock(req: Request): Promise<Response> {
  const secret = process.env.OPS_CLOCK_SECRET ?? "";
  const db = serviceDb();
  if (secret.length < 32 || !db) return Response.json({ error: "not configured" }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 10_000) return Response.json({ error: "too large" }, { status: 413 });
  if (!verifyRequest(secret, req.headers.get(SIGNATURE_HEADER), "POST", CLOCK_PATH, raw)) {
    return Response.json({ error: "bad signature" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const cmd = command.safeParse(body);
  if (!cmd.success) return Response.json({ error: "bad request" }, { status: 400 });

  const failed = (code?: string) => Response.json({ error: `database call failed (${code || "no answer"})` }, { status: 500 });
  if (cmd.data.job === "tick") {
    const { data, error } = await db.rpc("ops_svc_tick", { _dispatch: cmd.data.dispatch, _alert: cmd.data.alert });
    if (error) return failed(error.code);
    await deskTurn(db, data);
    // Career skill checks are deleted 12 months after they are finished, as the privacy policy promises.
    const { error: purgeError } = await db.rpc("skill_check_purge");
    if (purgeError) log(`skill check purge failed (${purgeError.code || "no answer"})`);
    // Coding answers whose marking was paused or lost (docs/coding-tests.md), once the clock has its reply.
    after(() => markAnswers({ limit: 5 }));
    // The academy's mailbox, about every 5 minutes while the superadmin has it on (docs/automation/operations.md).
    after(async () => {
      try {
        await runMailIntake({ repo: serviceMailRepo(db), zoho: zohoConfig(), log });
      } catch {
        log("mailbox: the database call failed");
      }
    });
    return Response.json(data);
  }
  if (cmd.data.job === "undo") {
    const { error } = await db.rpc("ops_svc_clock_undo", { _keys: cmd.data.keys, _error: cmd.data.error });
    return error ? failed(error.code) : Response.json({ ok: true });
  }

  const llm = learnerLlm();
  if (llm) {
    // Each agent's model route from the database (docs/automation/agents-24x7.md A1). The worker's code keeps the help
    // desk agents on private routes whatever this says. Before migration 20261226700000 (or on an error), the code's.
    const { data: routes, error: routesError } = await db.rpc("ops_svc_agent_routes");
    if (!routesError && Array.isArray(routes)) {
      llm.agentRoutes = new Map((routes as { agent: string; route: string }[]).map((r) => [r.agent, r.route]));
      llm.routeLog = log;
    }
  }
  let modelError: string | null;
  if (!llm) {
    modelError = "TUTOR_HUB_URL or TUTOR_HUB_KEY is missing in Vercel";
  } else if (cmd.data.job === "probe") {
    modelError = await probePrivateRoute(llm);
  } else {
    ({ modelError } = await runLearnerWork({
      tasks: serviceTaskRepo(db), learn: serviceLearnRepo(db), ops: serviceOpsRepo(db), llm,
      siteHost: new URL(publicEnv.NEXT_PUBLIC_SITE_URL).host, limit: PER_AGENT, budgetMs: BUDGET_MS, log,
      helpTests: serviceHelpTestRepo(db), web: webOptions(),
    }));
  }
  // The result decides whether the next tick hands out work or waits and tests again (ops.clock_tick). A run without
  // a model error says nothing new: it may not have called the model at all.
  if (modelError || cmd.data.job === "probe") {
    const { error } = await db.rpc("ops_svc_route_result", { _ok: modelError === null, _detail: modelError });
    if (error) return failed(error.code);
  }
  return Response.json({ ok: modelError === null, model_error: modelError });
}
