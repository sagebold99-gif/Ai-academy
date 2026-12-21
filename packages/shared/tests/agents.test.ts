import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AGENT_JOBS, DEPARTMENTS, TASK_TYPE_LABEL, agentForJob, itemsDone, safeRunError } from "../src/agents.js";

describe("agent jobs", () => {
  it("maps worker jobs to agents", () => {
    expect(agentForJob("ingest")?.agent).toBe("scout");
    expect(agentForJob("youtube-publish")?.agent).toBe("publisher");
    expect(agentForJob("ops-digest")?.agent).toBe("orchestrator");
    expect(agentForJob("video-insights")?.agent).toBe("analyst");
    expect(agentForJob("plan-week")?.agent).toBe("planner");
    expect(agentForJob("course-draft")?.agent).toBe("course-assistant");
    expect(agentForJob("tutor-answer")?.agent).toBe("tutor");
    expect(agentForJob("learner-nudges")?.agent).toBe("learner-success");
    expect(agentForJob("learn-pending")).toBeNull();
    expect(agentForJob("video-sample")).toBeNull();
    expect(agentForJob("toString")).toBeNull();
  });

  it("counts items from a number or the job's stats field", () => {
    expect(itemsDone("tutor-answer", { answered: 2, review: 1, failed: 0 })).toBe(2);
    expect(itemsDone("video-cleanup", 4)).toBe(4);
    expect(itemsDone("ingest", { new: 7, sources: 3 })).toBe(7);
    expect(itemsDone("brand-publish", { published: 2, due: 5 })).toBe(2);
    expect(itemsDone("ingest", undefined)).toBeNull();
    expect(itemsDone("ingest", { new: -1 })).toBeNull();
    expect(itemsDone("video-sample", { new: 2 })).toBeNull();
  });

  it("keeps run errors short and free of links and long tokens", () => {
    const msg = safeRunError(new Error(`401 from https://graph.example.com/v1?access_token=abc\n token ${"x".repeat(60)} expired`));
    expect(msg).toBe("401 from [link] token [hidden] expired");
    expect(safeRunError("y ".repeat(400)).length).toBeLessThanOrEqual(300);
    expect(safeRunError(new Error(""))).toBe("failed");
  });
});


describe("agents and the migrations stay in step", () => {
  const dir = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
  const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(dir + f, "utf8")).join("\n");

  it("every job's agent is in ops.agents", () => {
    for (const { agent } of Object.values(AGENT_JOBS)) expect(sql).toContain(`('${agent}',`);
  });
  it("every department is in ops.departments", () => {
    for (const d of DEPARTMENTS) expect(sql).toContain(`('${d}',`);
  });
  it("every labelled task type is in ops.task_types", () => {
    for (const t of Object.keys(TASK_TYPE_LABEL)) expect(sql).toContain(`('${t}',`);
  });
});
