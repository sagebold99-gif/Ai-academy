import { describe, expect, it } from "vitest";
import { personaPrompt } from "@academy/shared/personas";
import { supportHandler } from "../src/agents/support.js";
import { HELP_NOTES_SYSTEM, helpNotesHandler } from "../src/agents/help-notes.js";
import type { ClaimedTask, TaskContext } from "../src/agents/runtime.js";
import type { LlmOptions } from "../src/llm.js";

// Sam's standing work (docs/automation/agents-24x7.md, "Standing work"): new help notes for the superadmin's desk.

const task = (type: string, input: Record<string, unknown>): ClaimedTask => ({ id: 9, type, input, attempts: 1, parent_id: null, root_id: 9 });
const INPUT = {
  standing: true, count: 3,
  courses: [{ title: "Intro to LLM Engineering", slug: "intro-llm", level: "beginner", subtitle: "Start here", about: "Prompts and APIs.", free: true }],
  existing: ["faq.sign-in"],
};
const CTX: TaskContext = { chain: [], memory: [{ scope: "dept:student-success", key: "faq.certificates", value: { text: "Q: ... A: ..." } }] } as never;

function hub(reply: unknown): LlmOptions & { calls: { system: string; user: string }[] } {
  const calls: { system: string; user: string }[] = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as { messages: { content: string }[] };
    calls.push({ system: body.messages[0]!.content, user: body.messages[1]!.content });
    return new Response(JSON.stringify({ model: "groq/gpt-oss-120b", choices: [{ message: { content: JSON.stringify(reply) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { baseUrl: "https://hub.example/v1", model: "hub-private", apiKey: "k", timeoutMs: 1000, fetchImpl, calls };
}

describe("help notes (standing work)", () => {
  it("drafts new notes for the desk, never one that exists or repeats", async () => {
    const llm = hub({ notes: [
      { key: "free-courses", question: "Are any courses free?", answer: "Yes. Intro to LLM Engineering is free to start." },
      { key: "sign-in", question: "How do I sign in?", answer: "Use the code we email you on the sign-in page." },
      { key: "certificates", question: "Do I get a certificate?", answer: "The team will reply by email about certificates." },
      { key: "free-courses", question: "Is it free to start?", answer: "A repeat of the first note, dropped." },
      { key: "course-levels", question: "Which course should I start with?", answer: "Beginners start with Intro to LLM Engineering." },
    ] });
    const r = await helpNotesHandler(llm)(task("support.notes", INPUT), CTX);
    expect(r.output).toMatchObject({ notes: 2, _meta: { prompt: "help-notes@1" } });
    const h = r.handoffs![0]!;
    expect(h.type).toBe("help.notes");
    const input = h.input as { notes: { key: string }[]; owner_brief: { title: string; risk: string }; sections: unknown[] };
    expect(input.notes.map((n) => n.key)).toEqual(["free-courses", "course-levels"]);
    expect(input.owner_brief).toMatchObject({ title: "2 new help notes for the Help desk", risk: "low" });
    expect(input.sections).toHaveLength(2);
    // The model sees the course list and the notes that exist, never a learner's words.
    const user = JSON.parse(llm.calls[0]!.user) as { existing: string[]; courses: { page: string }[] };
    expect(user.existing).toEqual(expect.arrayContaining(["faq.sign-in", "faq.certificates"]));
    expect(user.courses[0]!.page).toBe("/courses/intro-llm");
  });

  it("hands nothing to the desk when every note already exists", async () => {
    const r = await helpNotesHandler(hub({ notes: [{ key: "sign-in", question: "How do I sign in?", answer: "Use the code we email you." }] }))(
      task("support.notes", INPUT), CTX);
    expect(r.output).toMatchObject({ notes: 0 });
    expect(r.handoffs).toBeUndefined();
  });

  it("speaks as Sam, and the Help desk sends standing work to it on its own model calls", async () => {
    expect(HELP_NOTES_SYSTEM.startsWith(personaPrompt("support-desk"))).toBe(true);
    const notes = hub({ notes: [{ key: "refunds", question: "Can I get a refund?", answer: "The team will reply by email about refunds." }] });
    const r = await supportHandler(hub({}), notes)(task("support.notes", INPUT), CTX);
    expect(notes.calls).toHaveLength(1);
    expect(r.handoffs![0]!.type).toBe("help.notes");
    await expect(supportHandler(hub({}))(task("support.notes", INPUT), CTX)).rejects.toThrow(/no model route for help notes/);
  });

  it("refuses work that isn't standing", async () => {
    await expect(helpNotesHandler(hub({ notes: [] }))(task("support.notes", { ...INPUT, standing: false }), CTX)).rejects.toThrow();
  });
});
