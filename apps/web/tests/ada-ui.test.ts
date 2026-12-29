import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blocks, isSitePath, RichText } from "@/components/ada/rich-text";
import { applyEvent, type AdaMessage } from "@/components/ada/use-ada-chat";

describe("links in Ada's answers", () => {
  it("only links to pages on this site", () => {
    expect(isSitePath("/dashboard/orders")).toBe(true);
    expect(isSitePath("/courses/rag?tier=cohort")).toBe(true);
    expect(isSitePath("https://evil.example")).toBe(false);
    expect(isSitePath("//evil.example")).toBe(false);
    expect(isSitePath("/\\evil.example")).toBe(false);
    expect(isSitePath("javascript:alert(1)")).toBe(false);
  });
});

describe("Ada's text blocks", () => {
  it("splits paragraphs and lists", () => {
    expect(blocks("Hello\nthere\n\n- one\n- two\n\n1. first\n2. second")).toEqual([
      { kind: "p", lines: ["Hello", "there"] },
      { kind: "ul", items: ["one", "two"] },
      { kind: "ol", items: ["first", "second"], start: 1 },
    ]);
  });
  it("keeps a step's number when bullets come before it", () => {
    expect(blocks("1. pick\n2. choose\n   - a\n   - b\n3. note").at(-1)).toEqual({ kind: "ol", items: ["note"], start: 3 });
  });
  it("shows *italics* and leaves sums alone", () => {
    const html = renderToStaticMarkup(RichText({ text: "*Detection* = boxes, **bold**, 2 * 3 * 4 and a*b*c" }));
    expect(html).toContain("<em>Detection</em> = boxes, <strong>bold</strong>, 2 * 3 * 4 and a*b*c");
  });
});

describe("stream events", () => {
  const base: AdaMessage = { id: "a", role: "assistant", content: "", streaming: true };
  it("builds up an answer and ends it", () => {
    let m = applyEvent(base, { type: "tools", used: ["my_orders"] });
    m = applyEvent(m, { type: "delta", text: "Hi " });
    m = applyEvent(m, { type: "delta", text: "there  \n" });
    m = applyEvent(m, { type: "handoff", handoff: { subject: "s", body: "b" } });
    m = applyEvent(m, { type: "done" });
    expect(m).toEqual({ id: "a", role: "assistant", content: "Hi there", streaming: false, tools: ["my_orders"], handoff: { subject: "s", body: "b" } });
  });

  it("keeps an error's help request", () => {
    const m = applyEvent(base, { type: "error", message: "limit", handoff: { subject: "s", body: "b" } });
    expect(m).toMatchObject({ streaming: false, error: "limit", handoff: { subject: "s" } });
  });
});

describe("where the button shows", async () => {
  const { hiddenOn, raisedOn, smallOn } = await import("@/components/ada/ada-launcher");
  it("hides during an exam and on the shared Present page, and sits higher on lesson pages", () => {
    expect(hiddenOn("/dashboard/exams/abc")).toBe(true);
    expect(hiddenOn("/dashboard/exams")).toBe(false);
    expect(hiddenOn("/dashboard/coding/tests/abc")).toBe(true);
    expect(hiddenOn("/dashboard/coding/tests")).toBe(false);
    expect(hiddenOn("/dashboard/orders")).toBe(false);
    expect(hiddenOn("/instructor/present/f2000000-0000-4000-8000-000000000001")).toBe(true);
    expect(hiddenOn("/instructor/courses")).toBe(false);
    expect(hiddenOn("/instructor/courses/c1/live/s1/teach")).toBe(true);
    expect(hiddenOn("/instructor/batches/b1/classes/s1/teach")).toBe(true);
    expect(hiddenOn("/instructor/courses/c1/live/s1")).toBe(false);
    expect(smallOn("/instructor/courses/c1/live/s1")).toBe(true);
    expect(smallOn("/instructor")).toBe(true);
    expect(smallOn("/instructors")).toBe(false);
    expect(smallOn("/dashboard")).toBe(false);
    expect(raisedOn("/learn/rag/intro")).toBe(true);
    expect(raisedOn("/learn/rag")).toBe(false);
  });
});
