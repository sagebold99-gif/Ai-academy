import { describe, expect, it } from "vitest";
import { asAgent, runDigest, runPlanWeek, type OpsRepo } from "../src/ops.js";

function fakeOps(over: Partial<OpsRepo> = {}): OpsRepo & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    available: async () => true,
    start: async (agent, job) => { calls.push(`start:${agent}:${job}`); return 41; },
    finish: async (run, ok, items, error) => { calls.push(`finish:${run}:${ok}:${items}:${error}`); },
    sendDigest: async () => { calls.push("digest"); return 1; },
    planWeek: async () => { calls.push("plan"); return 20; },
    ...over,
  };
}
const quiet = () => {};

describe("asAgent", () => {
  it("records a good run with its item count", async () => {
    const ops = fakeOps();
    const out = await asAgent(ops, "ingest", async () => ({ new: 5, sources: 7 }), quiet);
    expect(out).toEqual({ ran: true, result: { new: 5, sources: 7 } });
    expect(ops.calls).toEqual(["start:scout:ingest", "finish:41:true:5:null"]);
  });

  it("skips the job while the agent is off or stopped", async () => {
    const ops = fakeOps({ start: async () => null });
    const logs: string[] = [];
    let ran = false;
    const out = await asAgent(ops, "brand-publish", async () => { ran = true; }, (m) => logs.push(m));
    expect(out.ran).toBe(false);
    expect(ran).toBe(false);
    expect(logs[0]).toContain("agent publisher is switched off or stopped");
  });

  it("records a failure with a safe message and re-throws", async () => {
    const ops = fakeOps();
    await expect(asAgent(ops, "video-render", async () => { throw new Error("ffmpeg broke at https://x.example/a?t=1"); }, quiet))
      .rejects.toThrow("ffmpeg broke");
    expect(ops.calls[1]).toBe("finish:41:false:null:ffmpeg broke at [link]");
  });

  it("runs untracked before the migration is applied, or when the run can't be recorded", async () => {
    const before = fakeOps({ available: async () => false });
    expect((await asAgent(before, "ingest", async () => 3, quiet)).ran).toBe(true);
    expect(before.calls).toEqual([]);

    const broken = fakeOps({ start: async () => { throw new Error("connection reset"); } });
    const logs: string[] = [];
    expect((await asAgent(broken, "ingest", async () => 3, (m) => logs.push(m))).result).toBe(3);
    expect(logs[0]).toContain("running anyway");
  });

  it("runs jobs with no agent (video-sample) untracked", async () => {
    const ops = fakeOps();
    expect((await asAgent(ops, "video-sample", async () => "ok", quiet)).ran).toBe(true);
    expect(ops.calls).toEqual([]);
  });
});

describe("runDigest", () => {
  it("queues the digest when the migration is there", async () => {
    const ops = fakeOps();
    expect(await runDigest(ops, quiet)).toBe(1);
  });
  it("does nothing before the migration", async () => {
    const ops = fakeOps({ available: async () => false });
    expect(await runDigest(ops, quiet)).toBe(0);
    expect(ops.calls).toEqual([]);
  });
});

describe("runPlanWeek", () => {
  it("plans next week once the migration is there", async () => {
    const logs: string[] = [];
    expect(await runPlanWeek(fakeOps(), (m) => logs.push(m))).toBe(20);
    expect(logs[0]).toContain("waiting for approval");
  });
  it("does nothing before the migration", async () => {
    const ops = fakeOps({ available: async () => false });
    expect(await runPlanWeek(ops, () => {})).toBe(0);
    expect(ops.calls).toEqual([]);
  });
});
