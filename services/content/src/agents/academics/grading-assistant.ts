import { gradingAnswer, gradingDraftInput, type GradingDraftInput, type OutwardFields } from "./contracts.js";
import { askModel, DATA_RULE } from "../model.js";
import type { Handler } from "../runtime.js";
import { llmForRoute, type LlmOptions } from "../../llm.js";
import type { AgentSpec } from "../r4.js";
import { withPersona } from "@academy/shared/personas";

export const GRADING_PROMPT = "grading-draft@2";
export const GRADING_ROUTE = "hub-private" as const;

export const GRADING_SYSTEM = withPersona("grading-assistant", [
  "You help an instructor at an online AI academy grade a learner's assignment. You write a draft the instructor",
  "reads, changes if they like, and gives to the learner.",
  DATA_RULE,
  "Judge the submission only against the assignment's instructions. Be kind, plain and specific: say what works,",
  "then the most useful thing to improve, quoting or naming the part of the answer you mean.",
  "feedback: 2 to 6 sentences, written to the learner (\"you\"), no greeting or sign-off, no links.",
  "points: a whole number from 0 to max_points for the quality of the work. Do not take points off for lateness;",
  "the instructor decides that.",
  "rubric_notes: 1 to 6 short notes for the instructor (what you checked and why the points).",
  "If a link was submitted you cannot open it: judge the written answer only and say in a rubric note that the",
  "link needs the instructor's look. If there is no written answer, give 0 points only if nothing can be judged,",
  "and say so in the notes.",
  "If an owner_note is given, rewrite the previous draft to follow it.",
  'Reply with one JSON object and nothing else: {"feedback": "...", "points": 0, "rubric_notes": ["..."]}.',
].join("\n"));

export function buildGradingMessage(t: GradingDraftInput): string {
  return JSON.stringify({
    assignment: { title: t.assignment_title, instructions: t.instructions_md ?? "", max_points: t.max_points },
    submission: { text: t.body_text ?? "", link_submitted: Boolean(t.link_url), late: t.is_late, revision: t.revision },
    ...(t.owner_note ? { owner_note: t.owner_note, previous_draft: t.draft ?? "" } : {}),
  });
}

const clampPoints = (p: number, max: number) => Math.min(max, Math.max(0, Math.round(Number.isFinite(p) ? p : 0)));

/**
 * The Grading assistant (instructor relations). The submission is the learner's own words, so it goes only through
 * the private route. Code fixes the points into 0..max and adds the facts the model must not judge (late, link).
 */
export function gradingHandler(llm: LlmOptions): Handler {
  return async (task) => {
    const t = gradingDraftInput.parse(task.input);
    const a = await askModel({ llm, system: GRADING_SYSTEM, user: buildGradingMessage(t), schema: gradingAnswer });
    const points = clampPoints(a.value.points, t.max_points);
    const notes = [...a.value.rubric_notes];
    if (t.is_late) notes.push("Submitted after the due date (no points taken off in this suggestion).");
    if (t.link_url) notes.push("A link was submitted; the assistant did not open it.");
    const to = t.instructor_name?.trim() || "The course's instructor";
    const risk = t.is_late || t.link_url || !t.body_text ? "medium" : "low";
    const outward: OutwardFields = {
      owner_brief: {
        title: `Grading suggestion: ${t.assignment_title}`.slice(0, 120),
        summary: `Suggested ${points} of ${t.max_points} points with feedback for revision ${t.revision}. Approving shows it to ${to} next to the submission; the grade stays theirs.`.slice(0, 600),
        risk,
      },
      sections: [
        { label: "Assignment", text: `${t.assignment_title}\n\n${t.instructions_md ?? ""}`.trim().slice(0, 3000) },
        { label: "Submission", text: [t.body_text ?? "(no written answer)", t.link_url ? "A link was also submitted (not opened)." : ""].filter(Boolean).join("\n\n").slice(0, 3000) },
        { label: "Suggested points", text: `${points} of ${t.max_points}` },
        { label: "Notes for the instructor", text: notes.map((n) => `- ${n}`).join("\n").slice(0, 3000) },
      ],
      to,
      draft: a.value.feedback,
      draft_label: "Feedback for the learner",
    };
    const { owner_note: _n, draft: _d, ...base } = t;
    return {
      output: { points, max_points: t.max_points, notes: notes.length, _meta: { prompt: GRADING_PROMPT, route: llm.model, model: a.model } },
      handoffs: [{ type: "grading.share", input: { ...base, ...outward, points } }],
    };
  };
}

export const gradingAssistant: AgentSpec = {
  agent: "grading-assistant",
  job: "grading-draft",
  make: (d) => {
    const llm = llmForRoute(d.llm, GRADING_ROUTE, "grading-draft");
    return llm ? gradingHandler(llm) : "no private model route (hub-private): submissions are people's own words";
  },
};
