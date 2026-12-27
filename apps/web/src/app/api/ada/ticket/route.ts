import { z } from "zod";
import { getSessionUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { ownerSwitchOn, withinLimits } from "@/lib/ada/gate";
import { adaHubConfig, askAdaJson, HubError } from "@/lib/ada/hub";
import { audienceFor } from "@/lib/ada/limits";
import { modelTicket, ruleTicket, TICKET_JOB, ticketMessages } from "@/lib/ada/ticket";
import { runTools, type AdaDb } from "@/lib/ada/tools";
import { ADA_MAX_TURNS, type AdaAudience } from "@/lib/ada/types";

// Drafts a ticket from the conversation once the person says yes (docs/ticket-handover.md). It writes nothing and sends
// nothing: the person checks the draft and their Send goes through raiseTicket. With no model it uses their own words.

const NO_STORE = { "Cache-Control": "private, no-store" };

const bodySchema = z.object({
  turns: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(4000) })).min(1).max(ADA_MAX_TURNS)
    .refine((t) => t.some((x) => x.role === "user"), "nothing asked"),
  page: z.string().max(200).regex(/^\/[^\s]*$/).nullable().default(null),
});

/** Titles of their own courses and orders, for the course box. */
async function ownCourses(db: AdaDb, userId: string, audience: AdaAudience): Promise<string[]> {
  const found = await runTools({ db, userId, audience }, ["my_learning", "my_orders"]);
  const titles = found.flatMap((r) => {
    if (!("data" in r)) return [];
    const d = r.data as { courses?: { course: string }[]; orders?: { course: string }[] };
    return [...(d.courses ?? []), ...(d.orders ?? [])].map((x) => x.course);
  });
  return [...new Set(titles.filter(Boolean))].slice(0, 12);
}

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  const { turns, page } = parsed.data;
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "sign in" }, { status: 401, headers: NO_STORE });
  if (user.profile.is_suspended) return Response.json({ error: "suspended" }, { status: 403, headers: NO_STORE });

  const audience = audienceFor(user.roles);
  const db = await createClient();
  const courses = await ownCourses(db, user.id, audience).catch(() => []);
  const cfg = adaHubConfig();
  if (!cfg || !(await ownerSwitchOn(db)) || (await withinLimits(db, audience)) !== "ok") {
    return Response.json(ruleTicket(turns, courses), { headers: NO_STORE });
  }
  try {
    const value = await askAdaJson(cfg, TICKET_JOB, ticketMessages(turns, page), req.signal);
    return Response.json(modelTicket(value, turns, courses), { headers: NO_STORE });
  } catch (e) {
    console.warn(`ada ticket: model call ${e instanceof HubError ? e.kind : "failed"}`);
    return Response.json(ruleTicket(turns, courses), { headers: NO_STORE });
  }
}
