import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Guide } from "@/lib/guides";

const published = vi.hoisted(() => {
  // sitemap.ts reads the public env when it is imported.
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "sb_publishable_ci_placeholder_key";
  return { list: null as Guide[] | null };
});
vi.mock("@/lib/lms/catalog", () => ({ getCatalog: async () => ({ courses: [], paths: [] }) }));
vi.mock("@/lib/guides", async (original) => {
  const real = await original<typeof import("@/lib/guides")>();
  return { ...real, getGuides: () => published.list ?? real.getGuides() };
});

import { GUIDES_DIR, GUIDE_SLUG, GuideFormatError, NO_GUIDES_PARAM, getGuides, loadGuides, parseGuide, publishedGuides } from "@/lib/guides";
import sitemap from "@/app/sitemap";
import nextConfig from "../next.config";

const file = (front: string, body = "First paragraph.\n\n## A section\n\nMore text.") => `---\n${front}\n---\n\n${body}\n`;
const FRONT = "title: Evaluating RAG answers\ndescription: How to tell a good answer from a lucky one.\ndate: 2027-01-15";

describe("guide front matter", () => {
  it("reads the required fields and the text", () => {
    expect(parseGuide("evaluating-rag-answers", file(FRONT))).toEqual({
      slug: "evaluating-rag-answers",
      title: "Evaluating RAG answers",
      description: "How to tell a good answer from a lucky one.",
      date: "2027-01-15",
      updated: null,
      course: null,
      draft: false,
      body: "First paragraph.\n\n## A section\n\nMore text.",
    });
  });

  it("reads the optional fields, quoted values, blank lines, Windows line ends and a byte-order mark", () => {
    const source = `\uFEFF${file(`title: "RAG: what breaks first"\n\ndescription: 'Notes from three launches.'\ndate: 2027-01-15\nupdated: 2027-02-01\ncourse: shipping-rag-to-production\ndraft: true`).replace(/\n/g, "\r\n")}`;
    expect(parseGuide("rag-what-breaks-first", source)).toMatchObject({
      title: "RAG: what breaks first",
      description: "Notes from three launches.",
      updated: "2027-02-01",
      course: "shipping-rag-to-production",
      draft: true,
      body: "First paragraph.\n\n## A section\n\nMore text.",
    });
  });

  it("keeps a horizontal rule in the text out of the front matter", () => {
    expect(parseGuide("a", file(FRONT, "Before.\n\n---\n\nAfter.")).body).toBe("Before.\n\n---\n\nAfter.");
  });

  it.each([
    ["no front matter", "Just text.", /must start with a front-matter block/],
    ["an unclosed block", `---\n${FRONT}\n\nText.`, /not closed/],
    ["a missing title", file(FRONT.replace(/title: .*\n/, "")), /title is missing/],
    ["an empty title", file(FRONT.replace(/title: .*/, "title:")), /title is missing/],
    ["a missing description", file(FRONT.replace(/description: .*\n/, "")), /description is missing/],
    ["a missing date", file(FRONT.replace(/\ndate: .*/, "")), /date is missing/],
    ["a date in another format", file(FRONT.replace("2027-01-15", "15 Jan 2027")), /not a real day/],
    ["a day that doesn't exist", file(FRONT.replace("2027-01-15", "2027-02-30")), /not a real day/],
    ["an update before the publishing day", file(`${FRONT}\nupdated: 2027-01-01`), /earlier than date/],
    ["an unknown field", file(`${FRONT}\nauthor: Someone`), /unknown field "author"/],
    ["a field written twice", file(`${FRONT}\ntitle: Again`), /"title" is there twice/],
    ["a line that isn't key: value", file(`${FRONT}\njust some words`), /can't read the front-matter line/],
    ["a nested or indented value", file(`${FRONT}\n  draft: true`), /can't read the front-matter line/],
    ["a draft flag that isn't true or false", file(`${FRONT}\ndraft: yes`), /draft must be true or false/],
    ["a course that isn't a slug", file(`${FRONT}\ncourse: Shipping RAG`), /not a course slug/],
    ["no text", file(FRONT, ""), /no text after the front matter/],
    ["a level-one heading in the text", file(FRONT, "# Evaluating RAG answers\n\nText."), /level-one heading/],
    ["a title that is too long", file(FRONT.replace(/title: .*/, `title: ${"x".repeat(111)}`)), /title is longer/],
    ["a description that is too long", file(FRONT.replace(/description: .*/, `description: ${"x".repeat(201)}`)), /description is longer/],
  ])("refuses %s", (_what, source, reason) => {
    expect(() => parseGuide("a-guide", source)).toThrow(GuideFormatError);
    expect(() => parseGuide("a-guide", source)).toThrow(reason);
  });

  it("allows a # line inside a code block", () => {
    const body = "Run this:\n\n```bash\n# install\npip install ragas\n```\n\n## Next";
    expect(parseGuide("a-guide", file(FRONT, body)).body).toBe(body);
  });

  it("refuses a file name that would make a bad address, and names the guide in the error", () => {
    for (const slug of ["My Guide", "UPPER", "trailing-", "two--hyphens", "under_score", "../escape", NO_GUIDES_PARAM, ""]) {
      expect(GUIDE_SLUG.test(slug)).toBe(false);
      expect(() => parseGuide(slug, file(FRONT))).toThrow(/file name/);
    }
    expect(() => parseGuide("a-guide", "x")).toThrow(/^Guide "a-guide": /);
  });
});

describe("guides folder", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "guides-"));
    writeFileSync(path.join(dir, "README.md"), "# Not a guide\n");
    writeFileSync(path.join(dir, "notes.txt"), "not markdown");
    writeFileSync(path.join(dir, "older.md"), file(FRONT.replace("2027-01-15", "2027-01-02")));
    writeFileSync(path.join(dir, "newer.md"), file(FRONT.replace("2027-01-15", "2027-03-09")));
    writeFileSync(path.join(dir, "same-day-b.md"), file(FRONT));
    writeFileSync(path.join(dir, "same-day-a.md"), file(FRONT));
    writeFileSync(path.join(dir, "not-ready.md"), file(`${FRONT.replace("2027-01-15", "2027-06-01")}\ndraft: true`));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("lists every guide newest first and skips the README and other files", () => {
    expect(loadGuides(dir).map((g) => g.slug)).toEqual(["not-ready", "newer", "same-day-a", "same-day-b", "older"]);
  });

  it("never publishes a draft", () => {
    expect(publishedGuides(loadGuides(dir)).map((g) => g.slug)).toEqual(["newer", "same-day-a", "same-day-b", "older"]);
  });

  it("treats a missing folder as no guides and a broken file as an error", () => {
    expect(loadGuides(path.join(dir, "nope"))).toEqual([]);
    const broken = path.join(dir, "broken");
    mkdirSync(broken);
    writeFileSync(path.join(broken, "bad.md"), "no front matter");
    expect(() => loadGuides(broken)).toThrow(GuideFormatError);
  });

  it("every guide file in the repo is valid (content/guides)", () => {
    expect(GUIDES_DIR.endsWith(path.join("content", "guides"))).toBe(true);
    expect(() => loadGuides(GUIDES_DIR)).not.toThrow();
    expect(loadGuides(GUIDES_DIR).some((g) => g.slug.toLowerCase() === "readme")).toBe(false);
  });
});

describe("guide files in the build", () => {
  it("are shipped with every route that reads them from disk", () => {
    const includes = nextConfig.outputFileTracingIncludes ?? {};
    for (const route of ["/guides", "/guides/*", "/sitemap.xml"]) {
      expect(includes[route]).toContain("./content/guides/*.md");
    }
  });
});

describe("guides in the sitemap", () => {
  afterEach(() => {
    published.list = null;
    delete process.env.ALLOW_INDEXING;
  });
  const guide = (slug: string, date: string, updated: string | null = null): Guide =>
    ({ slug, title: slug, description: slug, date, updated, course: null, draft: false, body: "Text." });
  const urls = async () => (await sitemap()).map((p) => p.url);

  it("lists no guide addresses while there are no published guides", async () => {
    process.env.ALLOW_INDEXING = "true";
    published.list = [];
    expect((await urls()).filter((u) => u.includes("/guides"))).toEqual([]);
  });

  it("lists /guides and each published guide once there is one, with the day it last changed", async () => {
    process.env.ALLOW_INDEXING = "true";
    published.list = [guide("newer", "2027-03-09", "2027-03-20"), guide("older", "2027-01-02")];
    const pages = await sitemap();
    const base = "http://localhost:3000";
    expect(pages.map((p) => p.url).filter((u) => u.includes("/guides"))).toEqual([`${base}/guides`, `${base}/guides/newer`, `${base}/guides/older`]);
    expect(pages.find((p) => p.url.endsWith("/guides/newer"))?.lastModified).toEqual(new Date("2027-03-20T00:00:00Z"));
    expect(pages.find((p) => p.url.endsWith("/guides/older"))?.lastModified).toEqual(new Date("2027-01-02T00:00:00Z"));
  });

  it("stays empty while the site is closed to search engines", async () => {
    published.list = [guide("newer", "2027-03-09")];
    expect(await urls()).toEqual([]);
  });

  it("the repo's own published guides are what the site lists", () => {
    expect(getGuides().every((g) => !g.draft)).toBe(true);
  });
});
