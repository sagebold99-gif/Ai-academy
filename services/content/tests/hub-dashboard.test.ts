import { describe, expect, it } from "vitest";
import { chatRequest, llmForJob, llmForRoute, modelFor, onHubDashboard, withoutTrailingSlashes, type LlmOptions } from "../src/llm.js";

// The academy can call the LLM hub through its dashboard with its own app key (docs/llm-hub.md, "Through the hub dashboard").
const dash: LlmOptions = {
  baseUrl: "https://llm-hub-dashboard.example.workers.dev/v1",
  model: "hub-json",
  apiKey: "hubk_test_app_key",
  timeoutMs: 1000,
};

describe("hub dashboard mode", () => {
  it("is picked by the hubk_ key, not by the address", () => {
    expect(onHubDashboard(dash)).toBe(true);
    expect(onHubDashboard({ ...dash, apiKey: "cf-token" })).toBe(false);
    expect(onHubDashboard({ ...dash, apiKey: undefined })).toBe(false);
  });

  it("sends the plain route name, the key, the job and the cache ask, and no gateway headers", () => {
    const llm = llmForRoute(dash, "hub-json", "course-draft")!;
    expect(modelFor(llm)).toBe("hub-json");
    const { url, init } = chatRequest("sys", "user", llm, 0.2);
    expect(url).toBe("https://llm-hub-dashboard.example.workers.dev/v1/chat/completions");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer hubk_test_app_key");
    expect(headers["x-hub-job"]).toBe("course-draft");
    expect(headers["x-hub-cache-ttl"]).toBe("3600");
    expect(Object.keys(headers).some((h) => h.startsWith("cf-aig-"))).toBe(false);
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("hub-json");
    expect(body.metadata).toBeUndefined();
  });

  it("strips a dynamic/ prefix someone left in the model setting", () => {
    expect(modelFor({ ...dash, model: "dynamic/hub-fast" })).toBe("hub-fast");
  });

  it("keeps learners' words off the shared route: hub-private only when it is opened for the app, never cached", () => {
    expect(llmForRoute(dash, "hub-private", "tutor")).toBeNull();
    const priv = llmForRoute({ ...dash, privateGateway: "llm-hub-private" }, "hub-private", "tutor")!;
    expect(priv.model).toBe("hub-private");
    const headers = chatRequest("s", "u", priv, 0).init.headers as Record<string, string>;
    expect(headers["x-hub-cache-ttl"]).toBeUndefined();
    const tutor = llmForJob({ ...dash, privateGateway: "llm-hub-private" }, "tutor-answer")!;
    expect(tutor.model).toBe("hub-private");
    expect(tutor.cache).toBe(false);
  });

  it("holds tutor questions on the hub when the private route isn't opened (no Gemini for learners' words)", () => {
    expect(llmForJob(dash, "tutor-answer")).toBeNull();
    const gateway = { baseUrl: "https://gateway.ai.cloudflare.com/v1/acc/llm-hub/compat", model: "hub-json", timeoutMs: 1000 };
    expect(llmForJob(gateway, "tutor-answer")).toBeNull();
    // Off the hub (Ollama inside the job runner) the tutor keeps working as before.
    const local = { baseUrl: "http://127.0.0.1:11434/v1", model: "llama3.2:3b", timeoutMs: 1000 };
    expect(llmForJob(local, "tutor-answer")).toMatchObject({ model: "llama3.2:3b" });
    // Other jobs on the hub are unchanged.
    expect(llmForJob(dash, "summarise")).not.toBeNull();
  });
});

it("drops trailing slashes from the base URL, quickly even on a very long run", () => {
  expect(withoutTrailingSlashes("https://hub.test/v1//")).toBe("https://hub.test/v1");
  expect(withoutTrailingSlashes("https://hub.test/v1")).toBe("https://hub.test/v1");
  expect(withoutTrailingSlashes(`${"/".repeat(100_000)}x`)).toHaveLength(100_001);
});
