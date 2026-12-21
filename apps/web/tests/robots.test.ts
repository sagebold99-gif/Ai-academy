import { afterEach, describe, expect, it } from "vitest";
import robots from "@/app/robots";

describe("robots.txt", () => {
  afterEach(() => {
    delete process.env.ALLOW_INDEXING;
  });

  it("keeps crawlers out of the whole site by default (invite-only)", () => {
    expect(robots().rules).toEqual({ userAgent: "*", disallow: "/" });
  });

  it("opens public pages but keeps signed-in areas closed once indexing is allowed", () => {
    process.env.ALLOW_INDEXING = "true";
    const rules = robots().rules as { allow: string; disallow: string[] };
    expect(rules.allow).toBe("/");
    expect(rules.disallow).toEqual(expect.arrayContaining(["/admin", "/dashboard", "/learn", "/api/", "/checkout"]));
  });
});
