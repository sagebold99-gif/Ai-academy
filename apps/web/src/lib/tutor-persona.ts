/**
 * How the AI tutor presents itself in the lesson chat. Name, greeting, thinking states and small print are the
 * tutor's persona template from the agent team (Ada, Dec 24 2026); once packages/shared/src/personas.ts lands,
 * read these strings from there instead of keeping a copy here.
 * The tutor is always shown as an AI: the "AI tutor" label is part of the persona and never hidden.
 */
export type TutorPersona = {
  name: string;
  /** Always says it is an AI. Shown beside the name. */
  role: string;
  /** One line under the name. */
  tagline: string;
  /** First message in an empty chat. */
  greeting: string;
  /** Quick questions a learner can tap to fill the box. */
  starters: readonly string[];
  /** Status lines shown in turn while the tutor works on an answer. */
  thinking: readonly string[];
  /** Always shown under the chat box: says it is an AI and where answers come from. */
  smallPrint: string;
};

export const TUTOR_PERSONA: TutorPersona = {
  name: "Ada",
  role: "AI tutor",
  tagline: "Answers from this course's lessons",
  greeting: "Hi, I'm Ada, the AI tutor for this course. Ask me anything about these lessons.",
  starters: [
    "Explain this lesson in simpler words",
    "Can you give me a small example?",
    "What should I remember from this lesson?",
  ],
  thinking: ["Ada is reading the lessons…", "Ada is writing an answer…"],
  smallPrint: "Ada is an AI. Answers come only from this course's lessons, and a teacher follows up when Ada isn't sure.",
};

/** The status line to show `elapsedMs` into a wait: steps through the list, then stays on the last one. */
export function thinkingLine(persona: Pick<TutorPersona, "thinking">, elapsedMs: number, stepMs = 2500): string {
  const lines = persona.thinking;
  if (lines.length === 0) return "Thinking…";
  const i = Math.min(lines.length - 1, Math.max(0, Math.floor(elapsedMs / stepMs)));
  return lines[i];
}
