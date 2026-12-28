import { describe, expect, it } from "vitest";
import { indexItems, pagesFor, parseRecent, pushRecent, RECENT_MAX, score, search, type PaletteItem, type SearchIndex } from "@/lib/command-palette";

const index: SearchIndex = {
  courses: [
    {
      slug: "shipping-rag", title: "Shipping RAG to Production",
      modules: [{ title: "Retrieval basics", lessons: [{ slug: "chunking", title: "Chunking documents" }, { slug: "rerank", title: "Reranking results" }] }],
    },
    { slug: "agents", title: "Agentic System Design", modules: [{ title: "Tools", lessons: [{ slug: "tool-calls", title: "Tool calling" }] }] },
  ],
};

describe("palette index", () => {
  it("lists courses and lessons with links, titles only", () => {
    const items = indexItems(index);
    expect(items.map((i) => i.href)).toEqual([
      "/courses/shipping-rag", "/learn/shipping-rag/chunking", "/learn/shipping-rag/rerank", "/courses/agents", "/learn/agents/tool-calls",
    ]);
    expect(items[1]).toMatchObject({ kind: "lesson", title: "Chunking documents", hint: "Shipping RAG to Production · Retrieval basics" });
  });

  it("shows admin pages only to admins and signed-in pages only when signed in", () => {
    const anon = pagesFor(null).map((p) => p.href);
    expect(anon).toContain("/courses");
    expect(anon).not.toContain("/dashboard");
    expect(anon.some((h) => h.startsWith("/admin"))).toBe(false);
    const student = pagesFor(["student"]).map((p) => p.href);
    expect(student).toContain("/dashboard");
    expect(student.some((h) => h.startsWith("/admin") || h === "/instructor")).toBe(false);
    const admin = pagesFor(["admin"]).map((p) => p.href);
    expect(admin).toContain("/admin/activity");
    expect(admin).toContain("/admin/billing");
    expect(admin).toContain("/admin/campaigns");
    expect(admin).toContain("/admin/operations");
    expect(admin).toContain("/admin/search");
    expect(admin).toContain("/instructor");
  });
});

describe("matching", () => {
  const items = [...pagesFor(["student"]), ...indexItems(index)];
  it("needs every word, in any order, anywhere in the title or hint", () => {
    expect(search("chunk", items)[0]?.title).toBe("Chunking documents");
    expect(search("rag rerank", items).map((i) => i.title)).toEqual(["Reranking results"]);
    expect(search("zzz", items)).toEqual([]);
  });
  it("ranks a title that starts with the query first", () => {
    expect(search("tool", items)[0]?.title).toBe("Tool calling");
    expect(score("play", { title: "Code playground", kind: "page" })).toBeGreaterThan(0);
  });
  it("ignores case and accents", () => {
    expect(score("CHUNKING", { title: "Chunking documents", kind: "lesson" })).toBeGreaterThan(0);
    expect(score("resume", { title: "Résumé review", kind: "page" })).toBeGreaterThan(0);
  });
});

describe("recent items", () => {
  const item = (n: number): PaletteItem => ({ id: `page:/p${n}`, kind: "page", title: `P${n}`, href: `/p${n}` });
  it("keeps the newest eight, without repeats", () => {
    let list: PaletteItem[] = [];
    for (let n = 0; n < 12; n++) list = pushRecent(list, item(n));
    list = pushRecent(list, item(9));
    expect(list).toHaveLength(RECENT_MAX);
    expect(list[0]!.id).toBe("page:/p9");
    expect(list.filter((r) => r.id === "page:/p9")).toHaveLength(1);
  });
  it("drops anything that isn't a same-site link", () => {
    const raw = JSON.stringify([item(1), { ...item(2), href: "https://evil.example" }, { ...item(3), href: "//evil.example" }, { nope: 1 }]);
    expect(parseRecent(raw).map((r) => r.href)).toEqual(["/p1"]);
    expect(parseRecent("not json")).toEqual([]);
    expect(parseRecent(null)).toEqual([]);
  });
});
