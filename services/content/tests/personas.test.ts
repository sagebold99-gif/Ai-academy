import { describe, expect, it } from "vitest";
import { ADMISSIONS_CHECK_SYSTEM } from "../src/agents/office/admissions-check.js";
import { asksSystem, SECOND_LOOK_SYSTEM } from "../src/agents/office/intents.js";
import { personaPrompt, type PersonaKey } from "@academy/shared/personas";
import { TUTOR_SYSTEM } from "@academy/shared/tutor";
import { DISPATCH_SYSTEM } from "../src/agents/dispatcher.js";
import { QUALITY_SYSTEM } from "../src/agents/quality.js";
import { SUPPORT_SYSTEM } from "../src/agents/support.js";
import { SAFETY_SYSTEM } from "../src/agents/platform/trust-safety.js";
import { ADMISSIONS_SYSTEM } from "../src/agents/academics/admissions-advisor.js";
import { assessmentSystem } from "../src/agents/academics/assessment-designer.js";
import { CURRICULUM_SYSTEM } from "../src/agents/academics/curriculum-reviewer.js";
import { GRADING_SYSTEM } from "../src/agents/academics/grading-assistant.js";
import { INSTRUCTOR_SYSTEM } from "../src/agents/academics/instructor-success.js";
import { sortSystem } from "../src/agents/marketing/community.js";
import { emailSystem } from "../src/agents/marketing/email-marketer.js";
import { SYSTEM_PROMPT } from "../src/llm.js";
import { DRAFT_SYSTEM } from "../src/learn/jobs.js";
import { BRAND_SYSTEM_PROMPT } from "../src/brand/writer.js";
import { VIDEO_SYSTEM_PROMPT } from "../src/video/plan.js";
import { RESEARCH_SYSTEM_PROMPT } from "../src/research/plan.js";

const brand = { academy_name: "AI Academy", voice: "", banned_words: [], site_url: "https://shipaiacademy.com" } as never;

// Every model prompt starts with its agent's persona (docs/automation/personas.md), so a run always knows who it is.
const prompts: [PersonaKey, string][] = [
  ["finance-clerk", asksSystem("finance-clerk")], ["learner-success", asksSystem("learner-success")], ["admissions-advisor", asksSystem("admissions-advisor")],
  ["quality-gate", SECOND_LOOK_SYSTEM], ["quality-gate", ADMISSIONS_CHECK_SYSTEM],
  ["dispatcher", DISPATCH_SYSTEM], ["quality-gate", QUALITY_SYSTEM], ["support-desk", SUPPORT_SYSTEM],
  ["trust-safety", SAFETY_SYSTEM], ["admissions-advisor", ADMISSIONS_SYSTEM], ["assessment-designer", assessmentSystem(10, "final exam")],
  ["curriculum-reviewer", CURRICULUM_SYSTEM], ["grading-assistant", GRADING_SYSTEM], ["instructor-success", INSTRUCTOR_SYSTEM],
  ["community", sortSystem(brand)], ["email-marketer", emailSystem(brand)], ["writer", SYSTEM_PROMPT], ["writer", BRAND_SYSTEM_PROMPT],
  ["course-assistant", DRAFT_SYSTEM], ["video-producer", VIDEO_SYSTEM_PROMPT], ["video-producer", RESEARCH_SYSTEM_PROMPT],
  ["tutor", TUTOR_SYSTEM],
];

describe("agent prompts carry their persona", () => {
  it.each(prompts)("%s", (key, system) => {
    expect(system.startsWith(personaPrompt(key) + "\n\n")).toBe(true);
    expect(system).toContain("not a person");
    // No second "You are ..." that would contradict the persona's name.
    expect(system.slice(personaPrompt(key).length)).not.toMatch(/\nYou are (the|an?) /);
  });
});
