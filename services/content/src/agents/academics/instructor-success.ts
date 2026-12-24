import { instructorCheckInput, openingAnswer, type InstructorCheckInput, type OutwardFields } from "./contracts.js";
import { checklistLines, onboarding, readiness, type ReadinessItem } from "./readiness.js";
import { askModel, DATA_RULE } from "../model.js";
import type { Handler } from "../runtime.js";
import { llmForRoute, type LlmOptions } from "../../llm.js";
import type { AgentSpec } from "../r4.js";
import { withPersona } from "@academy/shared/personas";

export const INSTRUCTOR_PROMPT = "instructor-opening@2";
export const INSTRUCTOR_ROUTE = "hub-fast" as const;

export const INSTRUCTOR_SYSTEM = withPersona("instructor-success", [
  "You write one short, friendly opening line for an email from an online AI academy to one of its instructors.",
  DATA_RULE,
  "The email's checklist follows your line, so do not list or repeat the checklist items. One or two sentences,",
  "at most 200 characters, warm and plain, no greeting (the email adds \"Hi <name>\"), no links, no promises",
  "about money, dates or publishing.",
  "If an owner_note is given, rewrite the previous line to follow it.",
  'Reply with one JSON object and nothing else: {"opening": "..."}.',
].join("\n"));

/** Used when no model is set up: the checklist is the point, and it never needs a model. */
export function defaultOpening(kind: InstructorCheckInput["kind"], ready: boolean): string {
  if (kind === "onboarding") return "Welcome to the academy's instructors. Here is a short list to get your first course ready.";
  return ready
    ? "Your draft course meets the academy's checklist. When you are happy with it, ask us to review and publish it."
    : "Thanks for building your course with us. Here is where your draft stands against the academy's checklist.";
}

/**
 * Instructor success (instructor relations). The checklist is fixed code (readiness.ts); the model only writes the
 * opening line, and without a model a fixed line is used. Approving (instructor.send) emails it to the instructor.
 */
export function instructorHandler(llm: LlmOptions | null): Handler {
  return async (task) => {
    const t = instructorCheckInput.parse(task.input);
    const items: ReadinessItem[] = t.kind === "course" ? readiness(t.outline) : onboarding(t.has_headline, t.has_bio);
    const todo = items.filter((i) => !i.pass).length;
    const ready = todo === 0;
    let opening = defaultOpening(t.kind, ready);
    let model: string | null = null;
    if (llm) {
      const a = await askModel({
        llm, system: INSTRUCTOR_SYSTEM, schema: openingAnswer,
        user: JSON.stringify({
          kind: t.kind, first_name: t.instructor_name?.split(" ")[0] ?? null,
          ...(t.kind === "course" ? { course_title: t.course_title } : {}),
          items_done: items.length - todo, items_to_do: todo,
          ...(t.owner_note ? { owner_note: t.owner_note, previous_line: t.draft ?? "" } : {}),
        }),
      });
      opening = a.value.opening.replace(/https?:\/\/\S+/g, "").trim().slice(0, 240);
      model = a.model;
    }
    const lines = checklistLines(items);
    const who = t.instructor_name?.trim() || "The instructor";
    const outward: OutwardFields = {
      owner_brief: {
        title: (t.kind === "course" ? `Checklist for "${t.course_title}"` : `Onboarding checklist for ${who}`).slice(0, 120),
        summary: (t.kind === "course"
          ? `${who}'s draft course: ${items.length - todo} of ${items.length} checklist items done. Approving emails them the checklist.`
          : `${who} became an instructor this week and has no course yet. Approving emails them the getting-started list.`).slice(0, 600),
        risk: "low",
      },
      sections: [{ label: "Checklist", text: lines.join("\n").slice(0, 3000) }],
      to: who,
      draft: opening,
      draft_label: "Opening line",
    };
    const { owner_note: _n, draft: _d, ...base } = t;
    return {
      output: { kind: t.kind, items: items.length, to_do: todo, _meta: { prompt: INSTRUCTOR_PROMPT, route: llm?.model ?? null, model } },
      handoffs: [{ type: "instructor.send", input: { ...base, ...outward, items: lines } }],
    };
  };
}

export const instructorSuccess: AgentSpec = {
  agent: "instructor-success",
  job: "instructor-check",
  make: (d) => instructorHandler(llmForRoute(d.llm, INSTRUCTOR_ROUTE, "instructor-check")),
};
