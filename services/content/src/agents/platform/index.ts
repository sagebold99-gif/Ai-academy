import type { AgentSpec } from "../r4.js";
import { complianceHandler } from "./compliance.js";
import { financeClerk, reliability } from "../office/index.js";

/**
 * Agents of this group, in hand-off order (docs/automation/r4-agents.md). None waits for a model: only the
 * Finance clerk's payment answers use one.
 * Trust and safety is not here: it is a step of the help-ticket chain (learner-work.ts runHelpDesk), which runs both
 * in the website and in the GitHub agents job.
 */
export const platformAgents: AgentSpec[] = [
  { agent: "reliability", job: "reliability-check", make: (d) => reliability(d.siteUrl ? new URL(d.siteUrl).host : null) },
  { agent: "compliance", job: "compliance-check", make: (d) => complianceHandler({ siteUrl: d.siteUrl, fetchImpl: d.fetchImpl }) },
  { agent: "finance-clerk", job: "finance-check", make: (d) => financeClerk(d.llm) },
];
