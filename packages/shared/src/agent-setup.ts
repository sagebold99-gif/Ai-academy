import type { PersonaKey } from "./personas.js";

/**
 * How each agent does its work, for Admin > Agent activity (docs/automation/agent-activity.md): whether it asks a language
 * model or follows fixed rules, and what it can look at or use. The code picks the look-ups, never the model.
 * A test in services/content keeps `thinks` equal to the agents whose persona is really put in front of a prompt.
 */
export type AgentSetup = { thinks: "model" | "rules"; uses: readonly string[] };

export const AGENT_SETUP: Record<PersonaKey, AgentSetup> = {
  // Executive office
  orchestrator: { thinks: "rules", uses: ["every team's queue", "the daily model budget"] },
  dispatcher: { thinks: "model", uses: ["the fixed list of request types"] },
  "quality-gate": { thinks: "model", uses: ["the look-ups a draft was written from", "fresh records", "the word and link checks", "the lessons, to answer exam questions herself"] },
  auditor: { thinks: "rules", uses: ["every task, decision and memory change"] },
  // Academics
  "course-assistant": { thinks: "model", uses: ["the lesson and the course outline"] },
  "assessment-designer": { thinks: "model", uses: ["the lessons' text", "the exam's existing questions", "Gauri's last review of the course"] },
  "curriculum-reviewer": { thinks: "model", uses: ["the course outline", "the academy's checklist"] },
  // Student success
  tutor: { thinks: "model", uses: ["the course's lessons", "a web search on a fixed list of sites", "questions in course discussions"] },
  "support-desk": { thinks: "model", uses: ["the lesson", "courses and progress", "certificates", "orders", "the course list", "site faults", "help pages", "help notes"] },
  "learner-success": { thinks: "model", uses: ["courses, progress and certificates", "live classes", "approved reminder emails"] },
  "admissions-advisor": { thinks: "model", uses: ["the public course list", "mail to the academy (read only)"] },
  // Instructor relations
  "instructor-success": { thinks: "model", uses: ["the course outline", "the academy's checklist"] },
  "grading-assistant": { thinks: "model", uses: ["the assignment and the submitted work"] },
  // Marketing and growth
  scout: { thinks: "rules", uses: ["AI news feeds"] },
  planner: { thinks: "rules", uses: ["the academy's facts", "last week's numbers"] },
  writer: { thinks: "model", uses: ["the day's stories and the articles behind them", "the academy's facts"] },
  designer: { thinks: "rules", uses: ["the image card templates", "the contrast check"] },
  "video-producer": { thinks: "model", uses: ["the AI voice, captions and video renderer"] },
  publisher: { thinks: "rules", uses: ["LinkedIn, Instagram and YouTube, once their keys are set"] },
  community: { thinks: "model", uses: ["YouTube and Instagram comments, once their keys are set"] },
  analyst: { thinks: "rules", uses: ["YouTube and Instagram numbers, once their keys are set"] },
  "email-marketer": { thinks: "model", uses: ["the week's picked stories and approved posts"] },
  "campaign-manager": { thinks: "model", uses: ["the campaign calendar", "notes on past campaigns"] },
  // Finance and compliance
  "finance-clerk": { thinks: "model", uses: ["orders, invoices and payments"] },
  compliance: { thinks: "rules", uses: ["invoices, consent records and policy pages"] },
  // Platform operations
  reliability: { thinks: "rules", uses: ["health checks, jobs, backups and tokens", "a test of a lesson's page and video"] },
  "trust-safety": { thinks: "model", uses: ["the personal data and safety word checks"] },
};
