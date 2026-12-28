import { z } from "zod";
import { withPersona } from "@academy/shared/personas";
import type { LlmOptions } from "../../llm.js";
import { helpNotesAnswer, helpNotesInput, notesHandoff } from "../help-notes.js";
import { askModel, DATA_RULE } from "../model.js";
import { codeChecks } from "../quality.js";
import type { Handler } from "../runtime.js";

/**
 * The Quality gate on Sam's drafted help notes (notes.check, docs/automation/hand-overs.md): a note stays only when what it
 * says stands on the course pages. The rest are dropped and named on Agent activity. The database saves the kept ones
 * while the superadmin has handed that over.
 */
export const NOTES_CHECK_PROMPT = "notes-check@1";
const input = z.object({ notes: helpNotesAnswer.shape.notes });
const answer = z.object({ notes: z.array(z.object({ key: z.string().max(80), found: z.boolean(), answers: z.boolean(), why: z.string().max(300).default("") })).max(5) });

export const NOTES_CHECK_SYSTEM = withPersona("quality-gate", [
  "You check help notes that an online AI academy's help desk will answer learners from.",
  DATA_RULE,
  "You get the course pages and the notes. Judge each note on its own:",
  "found: true only when every fact in its answer is on the course pages.",
  "answers: true only when the answer itself settles the question; false when it says that someone will reply or look into it.",
  'Reply with one JSON object and nothing else: {"notes": [{"key": "...", "found": true or false, "answers": true or false, "why": "one short sentence"}]}.',
].join("\n"));

/** Numbers and pages a note names that the course pages don't have. */
export function unknownFacts(note: string, pages: string): string[] {
  const out: string[] = [];
  const numbers = new Set(pages.match(/\d+(?:\.\d+)?/g) ?? []);
  for (const n of new Set(note.match(/\d+(?:\.\d+)?/g) ?? [])) if (!numbers.has(n)) out.push(`the number ${n}`);
  for (const p of new Set(note.match(/\/courses\/[a-z0-9-]+/g) ?? [])) if (!pages.includes(p)) out.push(`the page ${p}`);
  return out;
}

export function notesCheckHandler(llm: LlmOptions, host: string | null): Handler {
  return async (task, ctx) => {
    const { notes } = input.parse(task.input);
    const { courses } = helpNotesInput.parse(ctx.source);
    const pages = courses.map(({ slug, free, ...c }) => ({ ...c, page: `/courses/${slug}`, price: free ? "free" : "see the course page" }));
    const all = JSON.stringify(pages);
    const a = await askModel({
      llm, system: NOTES_CHECK_SYSTEM, schema: answer, user: JSON.stringify({ course_pages: pages, notes }),
    });
    const said = new Map(a.value.notes.map((n) => [n.key, n]));
    const findings: string[] = [];
    const kept = notes.filter((n) => {
      const v = said.get(n.key);
      const missing = unknownFacts(n.answer, all);
      const why = missing.length ? `the course pages don't have ${missing.join(", ")}`
        : codeChecks(n.answer, host)[0]
          ?? (!v ? "it was not checked" : !v.found ? `not on the course pages. ${v.why}` : !v.answers ? `it doesn't answer its question. ${v.why}` : null);
      if (why) findings.push(`"${n.question}": ${why}`.trim().slice(0, 300));
      return !why;
    });
    const output = {
      passed: kept.length > 0, model_review: true, notes: kept.length, dropped: findings.length, findings,
      _meta: { prompt: NOTES_CHECK_PROMPT, route: llm.model, model: a.model },
    };
    return kept.length ? { output, handoffs: [notesHandoff(kept, "Sam drafted these from the course list, and Vera found each one on the course pages.")] } : { output };
  };
}
