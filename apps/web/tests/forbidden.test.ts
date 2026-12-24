import { describe, expect, it } from "vitest";
import { forbiddenCopy, rolesNeededFor } from "@/lib/auth/forbidden";

describe("rolesNeededFor", () => {
  it("uses the longest matching prefix", () => {
    expect(rolesNeededFor("/admin/week")).toEqual(["admin"]);
    expect(rolesNeededFor("/instructor/courses/1")).toEqual(["instructor", "admin"]);
    expect(rolesNeededFor("/courses")).toEqual([]);
  });
});

describe("forbiddenCopy", () => {
  it("names the signed-in account and the role the page needs", () => {
    const c = forbiddenCopy({ next: "/admin/week", email: "student@example.com", roles: ["student"] });
    expect(c.signedInAs).toBe("You're signed in as student@example.com (Student).");
    expect(c.needs).toBe("This page needs an Admin account.");
    expect(c.next).toBe("/admin/week");
  });
  it("lists several allowed roles", () => {
    expect(forbiddenCopy({ next: "/instructor", email: "a@b.c", roles: [] }).needs).toBe(
      "This page needs an Instructor or Admin account.",
    );
    expect(forbiddenCopy({ next: "/instructor", email: "a@b.c", roles: [] }).signedInAs).toContain("(no role)");
  });
  it("drops unsafe or looping next paths", () => {
    expect(forbiddenCopy({ next: "//evil.example/admin" }).next).toBeNull();
    expect(forbiddenCopy({ next: "https://evil.example" }).next).toBeNull();
    expect(forbiddenCopy({ next: "/forbidden?next=/admin" }).next).toBeNull();
    expect(forbiddenCopy({ next: "/login" }).next).toBeNull();
  });
  it("falls back to general text without a next path or user", () => {
    const c = forbiddenCopy({});
    expect(c.signedInAs).toBeNull();
    expect(c.needs).toBe("This account can't open that page.");
  });
});
