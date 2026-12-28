import type { HandOver } from "@academy/shared/agents";
import { persona } from "@academy/shared/personas";

/** Admin > Approvals > Handed over in words (docs/automation/hand-overs.md). The rules themselves are in SQL (ops.hand_over_why). */
export const HAND_OVER_TEXT: Record<HandOver, { title: string; agents: string[]; does: string; stays: string }> = {
  "owner.report": {
    title: "Routine reports", agents: ["orchestrator"],
    does: "Arjun files a health, compliance, finance or course report when everything in it was in a report you read in the last 30 days, and the team's morning report.",
    stays: "Anything new or worse, high risk, campaign reviews and emails we couldn't check.",
  },
  "assessment.draft": {
    title: "Exam question drafts", agents: ["assessment-designer", "quality-gate"],
    does: "Vera answers each of Nikhil's questions from the lessons, without seeing the marked answer. The ones she agrees on are saved to a draft exam.",
    stays: "Publishing an exam, quiz questions, and a draft where she disagrees with most of it.",
  },
  "help.notes": {
    title: "Help notes", agents: ["support-desk", "quality-gate"],
    does: "Sam's new notes are saved once Vera finds every fact on the course pages. A note she can't find there is dropped.",
    stays: "Your own notes: an agent never changes or replaces one.",
  },
  "instructor.send": {
    title: "Instructor checklists", agents: ["instructor-success"],
    does: "Rohan emails an instructor what their draft course still needs, at most once a week each. Test courses are skipped.",
    stays: "A second checklist in the same week.",
  },
  "grading.share": {
    title: "Grading suggestions", agents: ["grading-assistant"],
    does: "Priya's suggested feedback and points go straight to the instructor, next to the submission.",
    stays: "Nothing. The instructor still gives every grade.",
  },
  "discussion.reply": {
    title: "Course questions", agents: ["tutor", "quality-gate"],
    does: "Ada answers a question in a course discussion when the lessons cover it and Vera's check passes. It shows as Ada, an AI tutor.",
    stays: "Nothing. What the lessons don't cover, and every reply that says it didn't help, waits for the instructor as it does now.",
  },
  "fault.reply": {
    title: "Site faults", agents: ["reliability"],
    does: "When someone says a lesson doesn't work, Ojas opens its page and video. If both work, they get steps to try.",
    stays: "A page or video that is really broken, urgent requests, and anyone who asked for a person.",
  },
};

/** The agents a hand-over needs that take no work now: "Nikhil is off or stopped, so this waits." */
export function awayNote(action: HandOver, away: string[]): string | null {
  const names = HAND_OVER_TEXT[action].agents.filter((a) => a !== "orchestrator" && away.includes(a)).map((a) => persona(a)?.name ?? a);
  if (names.length === 0) return null;
  return `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} off or stopped, so this waits until you switch ${names.length === 1 ? "that agent" : "them"} on.`;
}
