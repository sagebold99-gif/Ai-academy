import { describe, expect, it } from "vitest";
import { agentForJob, itemsDone, safeRunError } from "../src/agents.js";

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
