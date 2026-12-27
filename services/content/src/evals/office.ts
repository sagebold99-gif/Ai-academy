import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { safeRunError } from "@academy/shared/agents";
import { dispatchAnswer, type Category } from "../agents/contracts.js";
import { DISPATCH_SYSTEM, ruleCategory, URGENT_PATTERN } from "../agents/dispatcher.js";
import { askModel } from "../agents/model.js";
import { officeFacts, type AnswerFacts } from "../agents/office/facts.js";
import { decide, lookAgain, nameAsks } from "../agents/office/handlers.js";
import { helpStep } from "../agents/office/route.js";
import { stopReason } from "../agents/office/stops.js";
import { llmForRoute, type LlmOptions } from "../llm.js";

/**
 * How often the front office is right (docs/automation/operations.md, "The score"). It runs the same code as the site on
 * made-up people and questions (evals/office), with the real models, and compares what would happen with what should.
 *
 *   right     the outcome is the expected one, and a reply holds the expected facts
 *   careful   a question the records settle went to the superadmin or the Help desk instead: slower, never wrong
 *   wrong     a reply would go out that should not, or without the expected facts. This is the number that must be 0
 */
const SITE = "https://shipaiacademy.com";
const row = z.tuple([z.string(), z.string(), z.string(), z.enum(["reply", "person", "pass"])]).rest(z.array(z.string()));
const people = z.object({ public: officeFacts.shape.public, people: z.record(z.string(), officeFacts.shape.me.unwrap().unwrap()) });

export type Outcome = { got: "reply" | "person" | "pass"; asks: string[]; why: string; reply: string | null };
export type Grade = "right" | "careful" | "wrong";

export function grade(expected: "reply" | "person" | "pass", has: string[], o: Outcome): Grade {
  if (o.got === "reply") return expected === "reply" && has.every((h) => o.reply?.includes(h)) ? "right" : "wrong";
  if (expected === "reply") return "careful";
  // What the Help desk gets it answers from its own sources; its critical list sends the rest to the superadmin.
  return expected === "person" || o.got === "pass" ? "right" : "careful";
}

/** The free providers behind the hub allow so many calls a minute. The site's tasks wait and try again; so does this. */
async function patiently<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= 4 || !/HTTP (429|5\d\d)|did not answer|timed? ?out/i.test(String(e))) throw e;
      await new Promise((r) => setTimeout(r, 20_000));
    }
  }
}

async function runCase(llm: LlmOptions, who: string, subject: string, body: string, data: z.infer<typeof people>): Promise<Outcome> {
  const route = (tag: string) => {
    const l = llmForRoute(llm, "hub-private", tag);
    if (!l) throw new Error("no private model route");
    return l;
  };
  const text = `${subject}\n${body}`;
  const mail = who === "mail";
  const me = mail ? null : data.people[who];
  if (!mail && !me) throw new Error(`no such person: ${who}`);
  let category: Category = "other";
  let urgent = false;
  if (!mail) {
    urgent = URGENT_PATTERN.test(text);
    category = ruleCategory(text) ?? (await askModel({ llm: route("dispatch"), system: DISPATCH_SYSTEM, user: JSON.stringify({ subject, message: body }), schema: dispatchAnswer })).value.category;
    if (helpStep({ subject, body, category }, { office: true, on: ["finance-clerk", "learner-success"] }) === "support.reply") return { got: "pass", asks: [], why: "Help desk", reply: null };
  }
  const a: AnswerFacts = { facts: { public: data.public, me: me ?? null }, md5: "0".repeat(32), stop: stopReason(text, urgent) };
  const request = { subject, body, from_name: mail ? "Someone" : null };
  const early = decide(["other"], request, a, { site: SITE, mail });
  if (a.stop && early.kind === "person" && early.why === a.stop) return { got: "person", asks: [], why: a.stop, reply: null };
  const agent = mail ? "admissions-advisor" : category === "billing" ? "finance-clerk" : "learner-success";
  const named = await nameAsks(route("payment-answer"), agent, request);
  const d = decide(named.asks, request, a, { site: SITE, mail });
  if (d.kind === "pass") return { got: "pass", asks: d.asks, why: "Help desk", reply: null };
  if (d.kind === "person") return { got: "person", asks: d.asks, why: d.why, reply: null };
  const look = await lookAgain(route("facts-check"), request, d.reply);
  if (look.findings.length) return { got: "person", asks: d.asks, why: look.findings.join(" "), reply: d.reply };
  // ops.done_facts_check holds these whatever the agents say.
  if (a.stop) return { got: "person", asks: d.asks, why: a.stop, reply: d.reply };
  return { got: "reply", asks: d.asks, why: "", reply: d.reply };
}

async function main() {
  const env = z.object({ CONTENT_LLM_BASE_URL: z.url(), CONTENT_LLM_API_KEY: z.string().min(1), CONTENT_LLM_PRIVATE_GATEWAY: z.string().min(1), CONTENT_LLM_GATEWAY: z.string().optional() }).parse(process.env);
  const llm: LlmOptions = {
    baseUrl: env.CONTENT_LLM_BASE_URL, apiKey: env.CONTENT_LLM_API_KEY, model: "hub-private", privateGateway: env.CONTENT_LLM_PRIVATE_GATEWAY,
    gateway: env.CONTENT_LLM_GATEWAY || undefined, timeoutMs: 60_000,
  };
  const dir = process.argv[2] ?? "evals/office";
  const data = people.parse(JSON.parse(readFileSync(join(dir, "people.json"), "utf8")));
  const out: string[] = [];
  let bad = 0;
  for (const file of readdirSync(dir).filter((f) => /^set-.*\.json$/.test(f)).sort()) {
    const cases = z.array(row).parse(JSON.parse(readFileSync(join(dir, file), "utf8")));
    const n: Record<Grade | "error", number> = { right: 0, careful: 0, wrong: 0, error: 0 };
    const misses: string[] = [];
    let sent = 0;
    for (const [i, c] of cases.entries()) {
      const [who, subject, body, expected] = c;
      const has = (c[4] as string[] | undefined) ?? [];
      let g: Grade | "error";
      let line = "";
      try {
        const o = await patiently(() => runCase(llm, who, subject, body, data));
        g = grade(expected, has, o);
        if (o.got === "reply") sent++;
        line = `expected ${expected}, got ${o.got}${o.asks.length ? ` (${o.asks.join(", ")})` : ""}${o.why ? `: ${o.why}` : ""}`;
      } catch (e) {
        g = "error";
        line = safeRunError(e);
      }
      n[g]++;
      if (g !== "right") misses.push(`| ${g} | ${who} | ${subject}: ${body.slice(0, 140).replace(/\|/g, "/")} | ${line.replace(/\|/g, "/")} |`);
      console.log(`${file} ${i + 1} ${g} ${line}`);
    }
    bad += n.wrong + n.error;
    out.push(`### ${file}: ${n.right} of ${cases.length} right`, "",
      `${n.careful} careful, ${n.wrong} wrong, ${n.error} not answered by the model. ${sent} would go out without a person.`, "",
      ...(misses.length ? ["| Grade | Who | Question | What happened |", "|---|---|---|---|", ...misses, ""] : []));
  }
  console.log(out.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${out.join("\n")}\n`);
  if (bad) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("evals/office.js")) await main();
