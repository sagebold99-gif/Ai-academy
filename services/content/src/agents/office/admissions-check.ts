import { z } from "zod";
import { withPersona } from "@academy/shared/personas";
import type { LlmOptions } from "../../llm.js";
import { ownerBrief } from "../contracts.js";
import { askModel, DATA_RULE } from "../model.js";
import { codeChecks } from "../quality.js";
import type { Handler } from "../runtime.js";

/**
 * The Quality gate on a course suggestion for a new sign-up (admissions.check): the same input Admissions would have put
 * on the superadmin's desk. Passed: the database emails it, or puts it on the desk while that is switched off
 * (ops.done_admissions_check). Not passed: it goes to the desk with what is wrong.
 */
export const ADMISSIONS_CHECK_PROMPT = "admissions-check@1";
const input = z.looseObject({
  headline: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  draft: z.string().min(2).max(4000),
  courses: z.array(z.object({ id: z.string(), title: z.string(), slug: z.string() })).min(1).max(2),
  catalog: z.looseObject({ courses: z.array(z.looseObject({ id: z.string(), title: z.string(), level: z.string().nullable().optional() })) }),
  owner_brief: ownerBrief,
});
const answer = z.object({ fits: z.boolean(), made_up: z.boolean(), promises: z.boolean(), why: z.string().max(300).default("") });

export const ADMISSIONS_CHECK_SYSTEM = withPersona("quality-gate", [
  "You check a course suggestion that an online AI academy is about to email to a person who just signed up.",
  DATA_RULE,
  "You get what they wrote about themselves (it may be empty), the suggested courses and the note to them.",
  "fits: true when each course suits what they wrote, or when they wrote nothing and the courses suit a beginner.",
  "made_up: true when the note says something about them that they did not write.",
  "promises: true when the note promises a job, a result, a price or a date.",
  'Reply with one JSON object and nothing else: {"fits": true or false, "made_up": true or false, "promises": true or false, "why": "one short sentence"}.',
].join("\n"));

export function admissionsCheckHandler(llm: LlmOptions): Handler {
  return async (task) => {
    const t = input.parse(task.input);
    const findings = codeChecks(t.draft, null);
    const known = new Map(t.catalog.courses.map((c) => [c.id, c.title]));
    if (t.courses.some((c) => known.get(c.id) !== c.title)) findings.push("It suggests a course that is not on sale.");
    const a = await askModel({
      llm, system: ADMISSIONS_CHECK_SYSTEM, schema: answer,
      user: JSON.stringify({
        person: { headline: t.headline ?? "", bio: t.bio ?? "" },
        suggested: t.courses.map((c) => ({ title: c.title, level: t.catalog.courses.find((x) => x.id === c.id)?.level ?? null })),
        note: t.draft,
      }),
    });
    if (!a.value.fits) findings.push(`A course may not suit them. ${a.value.why}`.trim());
    if (a.value.made_up) findings.push("The note says something they didn't write.");
    if (a.value.promises) findings.push("The note makes a promise.");
    const passed = findings.length === 0;
    const output = { passed, findings, _meta: { prompt: ADMISSIONS_CHECK_PROMPT, route: llm.model, model: a.model } };
    if (passed) return { output };
    return {
      output,
      handoffs: [{
        type: "admissions.send",
        input: { ...task.input, findings, owner_brief: { ...t.owner_brief, risk: "medium", summary: `${t.owner_brief.summary} The Quality gate found: ${findings.join(" ")}`.slice(0, 600) } },
      }],
    };
  };
}
