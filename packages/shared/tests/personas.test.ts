import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEPARTMENTS, OUTWARD_TASK_AUTHOR, TASK_TYPE_LABEL } from "../src/agents.js";
import { PERSONAS, PERSONA_KEYS, PERSONA_VERSION, TEAM_RULES, persona, personaLabel, personaPrompt, personasMarkdown, withPersona, type Persona } from "../src/personas.js";

const all = PERSONA_KEYS.map((k) => PERSONAS[k] as Persona);

describe("agent personas", () => {
  it("covers all 27 agents, each with its own name", () => {
    expect(all).toHaveLength(27);
    expect(new Set(all.map((p) => p.name)).size).toBe(27);
    for (const k of PERSONA_KEYS) expect(PERSONAS[k].key).toBe(k);
    expect(PERSONA_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
  });

  it("gives every persona the full template", () => {
    for (const p of all) {
      expect(DEPARTMENTS).toContain(p.department);
      expect(p.name).toMatch(/^[A-Z][a-z]+$/);
      expect(p.summary.startsWith(p.name)).toBe(true);
      expect(p.actions.length).toBeGreaterThanOrEqual(1);
      expect(p.dos.length).toBeGreaterThanOrEqual(3);
      expect(p.donts.length).toBeGreaterThanOrEqual(3);
      expect(p.handoffs.length).toBeGreaterThanOrEqual(1);
      expect(p.desk.length).toBeGreaterThan(5);
      // Rules read after "Always:" and "Never:", so each starts with a verb in lower case and has no full stop.
      for (const r of [...p.dos, ...p.donts]) {
        expect(r).toMatch(/^[a-z]/);
        expect(r.endsWith(".")).toBe(false);
      }
    }
  });

  it("names a known agent for each outward task", () => {
    for (const [type, agent] of Object.entries(OUTWARD_TASK_AUTHOR)) {
      expect(TASK_TYPE_LABEL).toHaveProperty([type]);
      expect(persona(agent), type).not.toBeNull();
    }
  });

  it("keeps the tutor clearly an AI in the chat", () => {
    const t = PERSONAS.tutor.chat;
    expect(PERSONAS.tutor.name).toBe("Ada");
    expect(t.label).toContain("AI");
    expect(t.greeting).toContain("AI tutor");
    expect(t.disclaimer).toContain("is an AI");
    expect(t.thinking.length).toBeGreaterThan(0);
  });

  it("puts the persona and the team rules in front of a prompt", () => {
    const s = withPersona("support-desk", "TASK RULES");
    expect(s.startsWith("You are Sam, the help desk assistant at AI Academy")).toBe(true);
    for (const r of TEAM_RULES) expect(s).toContain(r);
    expect(s).toContain("not a person");
    expect(s.endsWith("\n\nTASK RULES")).toBe(true);
    expect(personaPrompt("tutor")).toContain("Never: solve a graded exam");
  });

  it("finds personas by key, safely", () => {
    expect(persona("tutor")?.name).toBe("Ada");
    expect(persona("toString")).toBeNull();
    expect(personaLabel("tutor", "Tutor")).toBe("Ada (AI tutor)");
    expect(personaLabel("nobody", "Nobody")).toBe("Nobody");
  });
});

describe("personas stay in step with the database and the docs", () => {
  const dir = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
  const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(dir + f, "utf8")).join("\n");

  it("every persona is an agent in ops.agents", () => {
    for (const k of PERSONA_KEYS) expect(sql).toContain(`('${k}',`);
  });

  it("docs/automation/personas.md matches this file (run pnpm --filter @academy/shared personas:doc)", () => {
    const doc = readFileSync(fileURLToPath(new URL("../../../docs/automation/personas.md", import.meta.url)), "utf8");
    expect(doc).toBe(personasMarkdown() + "\n");
  });
});

describe("personas match the database rows", () => {
  // The first 26 agents got their names in one migration; an agent added later brings its own row.
  const sql = ["20261226800000_ops_agents_daily.sql", "20270104000000_sales_campaigns.sql"]
    .map((f) => readFileSync(fileURLToPath(new URL(`../../../supabase/migrations/${f}`, import.meta.url)), "utf8")).join("\n");
  it("sets each agent's persona name and duty as this file has them", () => {
    for (const p of all) expect(sql).toContain(`('${p.key}', '${p.name}', '${p.duty}')`);
  });
});
