import { describe, expect, it } from "vitest";
import { downloadName, lessonFileName, lessonFileUrl, lessonResources, parseLessonFileUrl, resourceLines, unusedLessonFiles } from "@/lib/lms/lesson-files";
import { lessonUpdateSchema } from "@/lib/validation/builder";

const LESSON = "f3000000-0000-4000-8000-000000000001";
const OTHER = "f3000000-0000-4000-8000-000000000002";
const name = lessonFileName("Week 1: Handout (final).DOCX", "0123456789abcdef");
const url = lessonFileUrl(LESSON, name);

describe("a lesson's files", () => {
  it("names them safely and finds them again from the link", () => {
    expect(name).toBe("0123456789ab-week-1-handout-final.docx");
    expect(parseLessonFileUrl(url)).toEqual({ lessonId: LESSON, name });
    expect(downloadName(name)).toBe("week-1-handout-final.docx");
  });
  it("takes nothing else for a lesson file", () => {
    for (const bad of [`${url}/x`, `${url}?a=1`, `/api/lesson-files/${LESSON}/..`, `/api/lesson-files/${LESSON}/a..b`, `/api/lesson-files/x/${name}`, `//evil.example${url}`, "https://x.com/a.pdf"]) {
      expect(parseLessonFileUrl(bad)).toBeNull();
    }
  });
  it("shows learners only https links and lesson files", () => {
    const ok = [{ label: "Site", url: "https://x.com" }, { label: "Handout", url }];
    expect(lessonResources([...ok, { label: "Trap", url: "javascript:alert(1)" }, { label: "Page", url: "/admin" }, { url: "https://x.com" }, null])).toEqual(ok);
    expect(lessonResources(null)).toEqual([]);
  });
  it("clears uploads nobody lists, after a day", () => {
    const now = Date.parse("2027-01-11T12:00:00Z");
    const stored = [
      { name, created_at: "2027-01-01T00:00:00Z" },
      { name: "aaaaaaaaaaaa-old.pdf", created_at: "2027-01-01T00:00:00Z" },
      { name: "bbbbbbbbbbbb-new.pdf", created_at: "2027-01-11T11:00:00Z" },
    ];
    expect(unusedLessonFiles(stored, [{ label: "Handout", url }], LESSON, now)).toEqual([`${LESSON}/aaaaaaaaaaaa-old.pdf`]);
  });
});

describe("saving a lesson's resources", () => {
  const base = { lessonId: LESSON, title: "T", slug: "t-1", kind: "article", duration_minutes: "5", pass_pct: "70", video_provider: "", video_ref: "", body_md: "" };
  it("keeps the editor's rows, files included", () => {
    const rows = [{ label: "Slides | v2", url: " https://x.com/s.pdf " }, { label: "", url: "" }, { label: "Handout", url }, { label: "", url: "https://y.com" }];
    expect(lessonUpdateSchema.parse({ ...base, resources: resourceLines(rows) }).resources).toEqual([
      { label: "Slides v2", url: "https://x.com/s.pdf" }, { label: "Handout", url }, { label: "https://y.com", url: "https://y.com" },
    ]);
  });
  it("says so for a name without a link, and refuses another lesson's file", () => {
    expect(lessonUpdateSchema.safeParse({ ...base, resources: resourceLines([{ label: "Slides", url: "" }]) }).success).toBe(false);
    expect(lessonUpdateSchema.safeParse({ ...base, resources: resourceLines([{ label: "Handout", url: lessonFileUrl(OTHER, name) }]) }).success).toBe(false);
  });
});
