import { describe, expect, it } from "vitest";
import { nextFromRedirectTo, parseEmailLink } from "@/lib/auth/sign-in";

const hash = "15ef3a964e2f503398e42a140915eab9a1198363c72da20b97620db5";

describe("parseEmailLink", () => {
  it("reads a link from the email template", () => {
    expect(
      parseEmailLink({
        token_hash: hash,
        type: "email",
        redirect_to: "https://shipaiacademy.com/auth/link?next=%2Fcourses%2Frag",
      }),
    ).toEqual({ tokenHash: hash, type: "email", next: "/courses/rag" });
  });
  it("defaults the type to email and the next page to the dashboard", () => {
    expect(parseEmailLink({ token_hash: hash })).toEqual({ tokenHash: hash, type: "email", next: "/dashboard" });
  });
  it("accepts signup and magiclink", () => {
    expect(parseEmailLink({ token_hash: hash, type: "signup" })?.type).toBe("signup");
    expect(parseEmailLink({ token_hash: hash, type: "magiclink" })?.type).toBe("magiclink");
  });
  it("refuses a missing or odd token and unknown types", () => {
    expect(parseEmailLink({})).toBeNull();
    expect(parseEmailLink({ token_hash: "short" })).toBeNull();
    expect(parseEmailLink({ token_hash: `${hash}<script>` })).toBeNull();
    expect(parseEmailLink({ token_hash: hash, type: "recovery" })).toBeNull();
    expect(parseEmailLink({ token_hash: [hash, hash] })).toBeNull();
  });
});

describe("nextFromRedirectTo", () => {
  it("keeps a same-site path", () => {
    expect(nextFromRedirectTo("https://shipaiacademy.com/auth/link?next=%2Fdashboard%2Forders")).toBe("/dashboard/orders");
  });
  it("drops anything that would leave the site", () => {
    expect(nextFromRedirectTo("https://shipaiacademy.com/auth/link?next=%2F%2Fevil.example")).toBe("/dashboard");
    expect(nextFromRedirectTo("https://shipaiacademy.com/auth/link?next=https%3A%2F%2Fevil.example")).toBe("/dashboard");
    expect(nextFromRedirectTo("https://shipaiacademy.com/auth/link?next=%2F%5Cevil.example")).toBe("/dashboard");
    expect(nextFromRedirectTo("not a url at all ::")).toBe("/dashboard");
    expect(nextFromRedirectTo(undefined)).toBe("/dashboard");
  });
});
