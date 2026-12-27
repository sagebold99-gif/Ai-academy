import type { AdaAudience } from "./types";

// Which of Ada's tools a message needs, decided by fixed rules in code (docs/automation/departments.md section 7:
// rules before models). The same message always runs the same tools, and the model never picks a tool, an
// argument or another person: every tool reads only the signed-in person's own data. Pure: tests/ada-intents.test.ts.

export const ADA_TOOLS = ["my_learning", "my_orders", "my_certificates", "my_help_requests", "my_teaching", "catalog"] as const;
export type AdaToolName = (typeof ADA_TOOLS)[number];

/** Who may use each tool. Visitors use none: signed out, Ada only searches the public help articles. */
export const TOOL_AUDIENCE: Record<AdaToolName, readonly Exclude<AdaAudience, "visitor">[]> = {
  my_learning: ["learner", "instructor", "admin"],
  my_orders: ["learner", "instructor", "admin"],
  my_certificates: ["learner", "instructor", "admin"],
  my_help_requests: ["learner", "instructor", "admin"],
  my_teaching: ["instructor", "admin"],
  catalog: ["learner", "instructor", "admin"],
};

export function toolAllowed(tool: AdaToolName, audience: AdaAudience): boolean {
  return audience !== "visitor" && TOOL_AUDIENCE[tool].includes(audience);
}

const RULES: { tool: AdaToolName; re: RegExp }[] = [
  { tool: "my_orders", re: /\b(order|orders|paid|pay|payment|payments|invoice|gst|refund|refunds|charged|charge|debited|deducted|upi|card|money|receipt|transaction|checkout|bought|purchase[ds]?|bill)\b/i },
  { tool: "my_certificates", re: /\b(certificates?|cert|certified)\b/i },
  { tool: "my_learning", re: /\b(my (courses?|learning|progress)|enroll(ed|ment)?|progress|continue|resume|lessons?|completed?|quiz(zes)?|exams?|score|stuck|access|cohort|not (opening|showing|visible))\b/i },
  { tool: "my_help_requests", re: /\b(ticket|tickets|help request|support request|my request|complaint|reply|replied|answer(ed)? (to|from) (the )?(team|support|help))\b/i },
  { tool: "my_teaching", re: /\b(teach|teaching|my (course|courses) (as|i teach)|course builder|instructor|publish(ed)?|unpublish|learners|students|grading|assignments?|live class(es)?|cohort price|seats?)\b/i },
  { tool: "catalog", re: /\b(price|prices|cost|fee|fees|how much|which course|recommend|suggest|available courses|catalog|catalogue|learning path|offer)\b/i },
];

/** The tools a message calls for that this audience may use, in a fixed order. */
export function toolsFor(message: string, audience: AdaAudience): AdaToolName[] {
  if (audience === "visitor") return [];
  const hit = new Set(RULES.filter((r) => r.re.test(message)).map((r) => r.tool));
  // A learner asking about certificates also needs their progress to say what is still missing.
  if (hit.has("my_certificates")) hit.add("my_learning");
  return ADA_TOOLS.filter((t) => hit.has(t) && toolAllowed(t, audience));
}

// Subjects only a person can settle. Ada still answers what she can, then offers a help request the person checks
// and sends. Ada never sends one by herself.
const PERSON_RE =
  /\b(refund|money back|charged twice|double (charge|payment)|paid twice|deducted|debited|not (received|opened|working|enrolled)|no access|can'?t (access|open|log ?in|sign ?in)|delete (my )?account|my data|wrong name|change (the )?name on|switch to (the )?cohort|upgrade to (the )?cohort|bug|broken|error|crash(ed|es)?|complain(t)?|(raise|open|create|log|file) (a |my )?(support )?(ticket|complaint|case)|speak to (a )?(human|person)|talk to (a )?(human|person|someone)|real person|human)\b/i;

export function needsPerson(message: string): boolean {
  return PERSON_RE.test(message);
}

// Said after an answer: it didn't settle it, so Ada offers a ticket instead of only trying again.
const STUCK_RE =
  /\b((did|does|do)(n['’]?t| not) (help|work|solve|fix|answer)|not (helpful|helping|solved|resolved|fixed)|un(solved|resolved)|still (not|the same|stuck|waiting|can'?t|cannot|doesn'?t|isn'?t|no|nothing|showing|having)|same (problem|issue|error)|no use|already (tried|did|done) (that|this|it))\b/i;

export const stillStuck = (message: string): boolean => STUCK_RE.test(message);
