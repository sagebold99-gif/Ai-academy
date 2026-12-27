import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearDraft, DRAFT_MAX_AGE_MS, draftKey, readDraft, writeDraft } from "@/lib/drafts";

// vitest runs in node: a tiny in-memory localStorage stands in for the browser's.
class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

describe("drafts", () => {
  beforeEach(() => { (globalThis as { window?: unknown }).window = { localStorage: new MemoryStorage() }; });
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });

  const key = draftKey({ userId: "u1", page: "/learn/lesson/l1", field: "tutor-question" });

  it("keys by user, page and field", () => {
    expect(key).toBe("aa:draft:v1:u1:/learn/lesson/l1:tutor-question");
    expect(draftKey({ userId: "u2", page: "/learn/lesson/l1", field: "tutor-question" })).not.toBe(key);
  });

  it("saves, reads back and clears", () => {
    expect(readDraft(key)).toBeNull();
    expect(writeDraft(key, "What is a vector?")).toBe(true);
    expect(readDraft(key)).toBe("What is a vector?");
    clearDraft(key);
    expect(readDraft(key)).toBeNull();
  });

  it("drops an empty text and an old draft", () => {
    writeDraft(key, "hello");
    writeDraft(key, "   ");
    expect(readDraft(key)).toBeNull();
    writeDraft(key, "old", 1000);
    expect(readDraft(key, 1000 + DRAFT_MAX_AGE_MS + 1)).toBeNull();
  });

  it("does nothing without a browser", () => {
    delete (globalThis as { window?: unknown }).window;
    expect(writeDraft(key, "x")).toBe(false);
    expect(readDraft(key)).toBeNull();
  });
});
