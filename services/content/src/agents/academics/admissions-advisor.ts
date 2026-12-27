import { admissionsAnswer, admissionsSuggestInput, fitInput, type AdmissionsSuggestInput, type Catalog } from "./contracts.js";
import { askModel, DATA_RULE } from "../model.js";
import type { Handler } from "../runtime.js";
import { llmForRoute, type LlmOptions } from "../../llm.js";
import type { AgentSpec } from "../r4.js";
import { withPersona } from "@academy/shared/personas";

export const ADMISSIONS_PROMPT = "admissions-suggest@2";
export const ADMISSIONS_ROUTE = "hub-private" as const;

export const ADMISSIONS_SYSTEM = withPersona("admissions-advisor", [
  "You help a person who just signed up at an online AI academy pick where to start.",
  DATA_RULE,
  "You get their headline and bio (their own words) and the academy's catalog. Pick 1 or 2 courses from the catalog",
  "that fit their stated goal and experience; a beginner course when in doubt. Use only course ids from the catalog.",
  "note: 2 or 3 short sentences to them (\"you\") saying why these fit, from what they wrote. No greeting, no prices,",
  "fees or discounts, no links, no promises about jobs or results.",
  "If an owner_note is given, follow it.",
  'Reply with one JSON object and nothing else: {"course_ids": ["..."], "note": "..."}.',
].join("\n"));

export const RULE_NOTE = "These are good first courses at the academy: they start from the basics and build up step by step.";

/** The beginner courses, in catalog order (at most 2); the first course if there is none. */
export function beginnerPick(c: Catalog): string[] {
  const b = c.courses.filter((x) => x.level === "beginner").slice(0, 2).map((x) => x.id);
  return b.length ? b : c.courses.slice(0, 1).map((x) => x.id);
}

/** A note that talks about money or links is replaced: the email carries no prices and only its own links. */
export function safeNote(note: string): string {
  const bad = /(₹|\brs\.?\s*\d|\binr\b|\bprice|\bfees?\b|\bdiscount|\bcoupon|\bfree (course|of charge|to join)|\bfor free\b|\bcosts?\b|https?:\/\/|www\.)/i;
  return bad.test(note) ? RULE_NOTE : note.trim();
}

/**
 * The Admissions advisor (student success). Rules first: with no headline and no bio, the beginner course(s). Else
 * the model picks 1 or 2 course ids from the catalog only (bios are people's own words, so the private route) and
 * code drops any id that isn't there. Approving (admissions.send) emails the suggestion.
 */
export function admissionsHandler(llm: LlmOptions): Handler {
  return async (task, ctx) => {
    const t: AdmissionsSuggestInput = admissionsSuggestInput.parse(task.input);
    if (t.catalog.courses.length === 0) throw new Error("the catalog has no published course");
    const byId = new Map(t.catalog.courses.map((c) => [c.id, c]));
    let ids: string[];
    let note: string;
    let method: "rule" | "model";
    let model: string | null = null;
    if (!t.headline && !t.bio && !t.owner_note) {
      ids = beginnerPick(t.catalog);
      note = RULE_NOTE;
      method = "rule";
    } else {
      const a = await askModel({
        llm, system: ADMISSIONS_SYSTEM, schema: admissionsAnswer,
        user: JSON.stringify({
          person: { headline: t.headline ?? "", bio: t.bio ?? "" },
          catalog: { courses: t.catalog.courses.map(({ id, title, level, outcomes }) => ({ id, title, level, outcomes })),
                     paths: t.catalog.paths.map(({ title, level, course_ids }) => ({ title, level, course_ids })) },
          ...(t.owner_note ? { owner_note: t.owner_note, previous_note: t.draft ?? "" } : {}),
        }),
      });
      model = a.model;
      ids = [...new Set(a.value.course_ids.filter((id) => byId.has(id)))].slice(0, 2);
      method = "model";
      note = safeNote(a.value.note);
      if (ids.length === 0) {
        ids = beginnerPick(t.catalog);
        note = RULE_NOTE;
        method = "rule";
      }
    }
    const courses = ids.map((id) => byId.get(id)!).map((c) => ({ id: c.id, title: c.title, slug: c.slug }));
    const name = t.first_name?.trim() || "A new learner";
    const send = fitInput({
      ...(({ owner_note: _n, draft: _d, ...rest }) => rest)(t),
      owner_brief: {
        title: `Course suggestion for ${name}`.slice(0, 120),
        summary: `${name} signed up recently and has not started a course. Suggested: ${courses.map((c) => c.title).join(" and ")} (${method === "rule" ? "beginner pick, by rule" : "picked from their profile"}). Approving emails it to them, with no prices.`.slice(0, 600),
        risk: "low" as const,
      },
      sections: [
        { label: "Suggested courses", text: courses.map((c) => `- ${c.title} (/courses/${c.slug})`).join("\n") },
        { label: "Their profile", text: [t.headline, t.bio].filter(Boolean).join("\n\n").slice(0, 3000) || "(no headline or bio)" },
      ],
      to: name,
      draft: note,
      draft_label: "Note in the email",
      courses,
    });
    return {
      output: { method, courses: courses.map((c) => c.id), _meta: { prompt: ADMISSIONS_PROMPT, route: method === "model" ? llm.model : null, model } },
      // The Quality gate looks first; before migration 20270110000000 it goes straight to the superadmin's desk.
      handoffs: [{ type: ctx.office ? "admissions.check" : "admissions.send", input: send }],
    };
  };
}

export const admissionsAdvisor: AgentSpec = {
  agent: "admissions-advisor",
  job: "admissions-suggest",
  make: (d) => {
    const llm = llmForRoute(d.llm, ADMISSIONS_ROUTE, "admissions-suggest");
    return llm ? admissionsHandler(llm) : "no private model route (hub-private): bios are people's own words";
  },
};
