import type { AgentSpec } from "../r4.js";
import { gradingAssistant } from "./grading-assistant.js";
import { assessmentDesigner } from "./assessment-designer.js";
import { curriculumReviewer } from "./curriculum-reviewer.js";
import { instructorSuccess } from "./instructor-success.js";
import { admissionsAdvisor } from "./admissions-advisor.js";
import { admissionsAll } from "../office/index.js";

/**
 * Agents of this group (academics, instructor relations, admissions), in hand-off order (docs/automation/r4-agents.md).
 * Each starts from its own scanner and hands off only to an outward type or a report, so the order is by department.
 * SQL: supabase/migrations/20261225120000_ops_r4_academics.sql.
 */
export const academicsAgents: AgentSpec[] = [
  assessmentDesigner,
  curriculumReviewer,
  instructorSuccess,
  gradingAssistant,
  {
    ...admissionsAdvisor,
    // The same agent also answers emails from people with no account (docs/automation/operations.md).
    make: (d) => {
      const h = admissionsAdvisor.make(d);
      return typeof h === "string" ? h : admissionsAll(d.llm, d.siteUrl ? new URL(d.siteUrl).host : null);
    },
  },
];
