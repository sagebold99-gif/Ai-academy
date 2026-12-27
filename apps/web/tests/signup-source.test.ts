import { describe, expect, it } from "vitest";
import { noteSignupSource } from "@/lib/signup-source";
import { cleanLanding, cleanUtm, formatSource, parseSource, sourceFromVisit, SRC_COOKIE, SRC_COOKIE_DAYS } from "@/lib/source-cookie";

const visit = (query: string, path = "/courses/data-science") => {
  const params = new URLSearchParams(query);
  return sourceFromVisit((name) => params.get(name), path);
};

describe("campaign link cookie", () => {
  it("has its own name and lasts 30 days", () => {
    expect(SRC_COOKIE).toBe("aia_src");
    expect(SRC_COOKIE_DAYS).toBe(30);
  });
  it("accepts short lower-case values and lower-cases the rest", () => {
    expect(cleanUtm("LinkedIn")).toBe("linkedin");
    expect(cleanUtm(" newsletter_dec.27-a ")).toBe("newsletter_dec.27-a");
    expect(cleanUtm("a".repeat(40))).toBe("a".repeat(40));
    for (const bad of ["", " ", "a".repeat(41), "two words", "a|b", "a/b", "<script>", "asha@example.com", "naïve", "a%20b", null, undefined]) {
      expect(cleanUtm(bad), String(bad)).toBeNull();
    }
  });
  it("accepts a plain landing path of up to 120 characters", () => {
    expect(cleanLanding("/")).toBe("/");
    expect(cleanLanding("/courses/data-science")).toBe("/courses/data-science");
    expect(cleanLanding("/" + "a".repeat(119))).toHaveLength(120);
    for (const bad of ["", "courses", "/courses?x=1", "/a b", "/a|b", "/a.b", "/%2e%2e", "/" + "a".repeat(120), "https://evil.example/", null]) {
      expect(cleanLanding(bad), String(bad)).toBeNull();
    }
  });
  it("needs utm_source; the other parts are optional", () => {
    expect(visit("utm_medium=cpc&utm_campaign=x")).toBeNull();
    expect(visit("utm_source=")).toBeNull();
    expect(visit("utm_source=bad value")).toBeNull();
    expect(visit("utm_source=Google&utm_medium=CPC&utm_campaign=ds_launch")).toEqual({
      source: "google", medium: "cpc", campaign: "ds_launch", landing: "/courses/data-science",
    });
    expect(visit("utm_source=mail&utm_medium=<b>&ref=ABCD2345", "/a b")).toEqual({ source: "mail", medium: null, campaign: null, landing: null });
  });
  it("stores source|medium|campaign|/path and reads it back", () => {
    const full = { source: "google", medium: "cpc", campaign: "ds_launch", landing: "/courses/data-science" };
    expect(formatSource(full)).toBe("google|cpc|ds_launch|/courses/data-science");
    expect(parseSource(formatSource(full))).toEqual(full);
    const bare = { source: "mail", medium: null, campaign: null, landing: null };
    expect(formatSource(bare)).toBe("mail|||");
    expect(parseSource("mail|||")).toEqual(bare);
    expect(parseSource("mail||dec|/")).toEqual({ source: "mail", medium: null, campaign: "dec", landing: "/" });
  });
  it("refuses a cookie value we would not have written", () => {
    for (const bad of [
      "", "mail", "mail||", "mail||||", "|cpc|x|/", "Mail|||", "mail|CPC||", "mail|a b||", "mail|||courses", "mail|||/a?b=1",
      "mail|||/" + "a".repeat(120), "<script>|||", "mail|cpc|x|/|extra", "a".repeat(41) + "|||", null, undefined,
    ]) {
      expect(parseSource(bad), String(bad)).toBeNull();
    }
  });
});

describe("recording the sign-up source", () => {
  type Call = { fn: string; args: unknown };
  const client = (error: { code?: string; message?: string } | null, calls: Call[] = []) => ({
    calls,
    rpc: async (fn: string, args: unknown) => { calls.push({ fn, args }); return { data: null, error }; },
  });

  it("calls learn_note_source with the four values, nulls for what is missing", async () => {
    const c = client(null);
    expect(await noteSignupSource(c, "google|cpc|ds_launch|/courses/data-science")).toBe("saved");
    expect(await noteSignupSource(c, "mail|||")).toBe("saved");
    expect(c.calls).toEqual([
      { fn: "learn_note_source", args: { _source: "google", _medium: "cpc", _campaign: "ds_launch", _landing: "/courses/data-science" } },
      { fn: "learn_note_source", args: { _source: "mail", _medium: null, _campaign: null, _landing: null } },
    ]);
  });
  it("does not call the database for a value that isn't ours", async () => {
    const c = client(null);
    expect(await noteSignupSource(c, "<script>|||")).toBe("invalid");
    expect(await noteSignupSource(c, undefined)).toBe("invalid");
    expect(c.calls).toEqual([]);
  });
  it("fails quietly when the function is missing or the call breaks, so the cookie can stay", async () => {
    // PostgREST's answer when the migration hasn't been applied yet.
    expect(await noteSignupSource(client({ code: "PGRST202", message: "Could not find the function public.learn_note_source" }), "mail|||")).toBe("failed");
    expect(await noteSignupSource(client({ code: "42501", message: "permission denied" }), "mail|||")).toBe("failed");
    const broken = { rpc: async () => { throw new Error("network down"); } };
    expect(await noteSignupSource(broken, "mail|||")).toBe("failed");
  });
});
