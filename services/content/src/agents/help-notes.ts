import { z } from "zod";
import { withPersona } from "@academy/shared/personas";
import { askModel, DATA_RULE } from "./model.js";
import { memoryNotes, type Handler, type Handoff } from "./runtime.js";
import type { LlmOptions } from "../llm.js";

// Standing work for the Help desk (docs/automation/agents-24x7.md, "Standing work"): once a day, Sam drafts new help
// notes from the course catalogue, for questions learners are likely to ask. The superadmin approves them on the desk
// (help.notes); only then do they become help notes the Help desk answers from.

export const HELP_NOTES_PROMPT = "help-notes@1";

export const helpNotesInput = z.object({
  standing: z.literal(true),
  count: z.number().int().min(1).max(5).default(3),
  courses: z.array(z.object({
    title: z.string().max(160), slug: z.string().max(120), level: z.string().max(40),
    subtitle: z.string().max(300).default(""), about: z.string().max(800).default(""), free: z.boolean(),
  })).max(30),
  existing: z.array(z.string().max(80)).max(200).default([]),
});
export type HelpNotesInput = z.infer<typeof helpNotesInput>;

const KEY = /^[a-z0-9][a-z0-9-]{1,70}$/;
export const helpNotesAnswer = z.object({
  notes: z.array(z.object({
    key: z.string().trim().toLowerCase().regex(KEY),
    question: z.string().trim().min(8).max(300),
    answer: z.string().trim().min(20).max(1500),
  })).min(1).max(5),
});

export const HELP_NOTES_SYSTEM = withPersona("support-desk", [
  "You write new help notes for the academy's help desk: short questions learners are likely to ask, each with a",
  "plain answer.",
  DATA_RULE,
  "Use only facts in the course list. Never invent prices, discounts, dates, refunds, certificates or job promises;",
  "for money, dates or anything the list doesn't say, answer that the team will reply by email.",
  "Each note: \"key\" in lower-case words joined by hyphens (2 to 6 words), \"question\" as a learner would ask it,",
  "\"answer\" in 1 to 4 short sentences. Skip any topic whose key is already in \"existing\".",
  'Reply with one JSON object and nothing else: {"notes": [{"key": "...", "question": "...", "answer": "..."}]}.',
].join("\n"));

export function buildHelpNotesMessage(t: HelpNotesInput, notes: { key: string; text: string }[]): string {
  return JSON.stringify({
    count: t.count,
    courses: t.courses.map(({ title, slug, level, subtitle, about, free }) => ({ title, page: `/courses/${slug}`, level, subtitle, about, free })),
    existing: [...new Set([...t.existing, ...notes.map((n) => n.key)])].slice(0, 200),
  });
}

/** The desk item for new notes. */
export function notesHandoff(notes: z.infer<typeof helpNotesAnswer>["notes"], how: string): Handoff {
  return {
    type: "help.notes",
    input: {
      owner_brief: {
        title: `${notes.length} new help note${notes.length === 1 ? "" : "s"} for the Help desk`,
        summary: `${how} Approving saves them as your help notes, which the Help desk answers learners from. Nothing is sent.`,
        risk: "low",
      },
      sections: notes.map((n) => ({ label: n.question.slice(0, 80), text: n.answer })),
      notes,
    },
  };
}

/** Turns the model's notes into a desk item; a note whose key already exists, or that repeats another key, is dropped. */
export function helpNotesHandler(llm: LlmOptions): Handler {
  return async (task, ctx) => {
    const t = helpNotesInput.parse(task.input);
    const known = memoryNotes(ctx.memory, "dept:student-success");
    const a = await askModel({ llm, system: HELP_NOTES_SYSTEM, user: buildHelpNotesMessage(t, known), schema: helpNotesAnswer });
    const taken = new Set([...t.existing, ...known.map((n) => n.key)].map((k) => k.replace(/^faq\./, "")));
    const notes: z.infer<typeof helpNotesAnswer>["notes"] = [];
    for (const n of a.value.notes) {
      if (taken.has(n.key) || notes.length >= t.count) continue;
      taken.add(n.key);
      notes.push(n);
    }
    const meta = { prompt: HELP_NOTES_PROMPT, route: llm.model, model: a.model };
    if (notes.length === 0) return { output: { notes: 0, _meta: meta } };
    // Handed over: Vera looks for each note on the course pages first (handed/notes-check.ts).
    if (ctx.handed?.includes("help.notes")) return { output: { notes: notes.length, _meta: meta }, handoffs: [{ type: "notes.check", input: { notes } }] };
    return { output: { notes: notes.length, _meta: meta }, handoffs: [notesHandoff(notes, "Sam drafted these from the course list.")] };
  };
}
