import { describe, expect, it } from "vitest";
import { relatedCourses } from "@/lib/lms/related";

const c = (id: string) => ({ id, slug: id });
// Catalogue order: intro, rag, agents, fde, ds, ml. One path holds intro, rag and agents (in path order: intro, agents, rag).
const courses = ["intro", "rag", "agents", "fde", "ds", "ml"].map(c);
const paths = [{ courses: [c("intro"), c("agents"), c("rag")] }, { courses: [c("ds"), c("ml")] }];
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("related courses", () => {
  it("puts courses from the same learning path first, in path order, then the rest in catalogue order", () => {
    expect(ids(relatedCourses({ courses, paths }, "rag"))).toEqual(["intro", "agents", "fde"]);
    expect(ids(relatedCourses({ courses, paths }, "ds"))).toEqual(["ml", "intro", "rag"]);
  });

  it("falls back to catalogue order for a course in no path", () => {
    expect(ids(relatedCourses({ courses, paths }, "fde"))).toEqual(["intro", "rag", "agents"]);
  });

  it("never lists the course itself, never repeats one and gives at most three", () => {
    const twice = [...paths, { courses: [c("rag"), c("intro"), c("ml")] }];
    const list = ids(relatedCourses({ courses, paths: twice }, "rag"));
    expect(list).toEqual(["intro", "agents", "ml"]);
    expect(new Set(list).size).toBe(list.length);
  });

  it("skips path entries that are not in the public catalogue (test or unpublished courses)", () => {
    const withHidden = [{ courses: [c("rag"), c("test-course"), c("agents")] }];
    expect(ids(relatedCourses({ courses, paths: withHidden }, "rag"))).toEqual(["agents", "intro", "fde"]);
  });

  it("works for a course that is not in the catalogue itself (a test course opened by link) and for small catalogues", () => {
    expect(ids(relatedCourses({ courses, paths }, "test-course"))).toEqual(["intro", "rag", "agents"]);
    expect(relatedCourses({ courses: [c("only")], paths: [] }, "only")).toEqual([]);
    expect(ids(relatedCourses({ courses, paths }, "rag", 1))).toEqual(["intro"]);
  });
});
