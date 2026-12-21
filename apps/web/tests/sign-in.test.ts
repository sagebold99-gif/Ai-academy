import { describe, expect, it } from "vitest";
import {
  LOGIN_ERRORS,
  OAUTH_PROVIDERS,
  linkErrorKey,
  loginErrorMessage,
  parseLinkFragment,
  providerEnabledFromSettings,
  providersFromSettings,
  signInIntro,
} from "@/lib/auth/sign-in";
import { oauthStartSchema } from "@/lib/validation/auth";

describe("providerEnabledFromSettings", () => {
  it("reads the provider flag from Supabase's public settings", () => {
    expect(providerEnabledFromSettings({ external: { google: false, email: true } }, "google")).toBe(false);
    expect(providerEnabledFromSettings({ external: { google: true } }, "google")).toBe(true);
  });
  it("returns null when the answer doesn't say", () => {
    expect(providerEnabledFromSettings(null, "google")).toBeNull();
    expect(providerEnabledFromSettings({}, "google")).toBeNull();
    expect(providerEnabledFromSettings({ external: { email: true } }, "google")).toBeNull();
    expect(providerEnabledFromSettings({ external: { google: "yes" } }, "google")).toBeNull();
  });
});

describe("providersFromSettings", () => {
  it("reads Google, GitHub and LinkedIn by Supabase's provider names", () => {
    expect(providersFromSettings({ external: { google: false, github: true, linkedin_oidc: true, linkedin: false } })).toEqual({
      google: false,
      github: true,
      linkedin_oidc: true,
    });
  });
  it("leaves a provider the answer doesn't mention as null", () => {
    expect(providersFromSettings({ external: { github: false } })).toEqual({ google: null, github: false, linkedin_oidc: null });
    expect(providersFromSettings("nope")).toEqual({ google: null, github: null, linkedin_oidc: null });
  });
});

describe("signInIntro", () => {
  it("names each switched-on provider", () => {
    expect(signInIntro([])).toBe("We email you a sign-in link.");
    expect(signInIntro(["github"])).toBe("Continue with GitHub, or get an email sign-in link.");
    expect(signInIntro(["github", "linkedin_oidc"])).toBe("Continue with GitHub or LinkedIn, or get an email sign-in link.");
    expect(signInIntro([...OAUTH_PROVIDERS])).toBe("Continue with Google, GitHub or LinkedIn, or get an email sign-in link.");
  });
});

describe("oauthStartSchema", () => {
  it("accepts only the supported providers", () => {
    for (const provider of OAUTH_PROVIDERS) expect(oauthStartSchema.safeParse({ provider }).success).toBe(true);
    expect(oauthStartSchema.safeParse({ provider: "linkedin" }).success).toBe(false);
    expect(oauthStartSchema.safeParse({ provider: "facebook" }).success).toBe(false);
  });
});

describe("linkErrorKey", () => {
  it("spots a cancelled GitHub or LinkedIn sign-in", () => {
    expect(linkErrorKey({ error: "access_denied", message: "The user has denied your application access." })).toBe("cancelled");
    expect(linkErrorKey({ errorCode: "access_denied" })).toBe("cancelled");
    expect(linkErrorKey({ message: "user cancelled the authorization" })).toBe("cancelled");
  });
  it("spots an account with no verified email", () => {
    expect(linkErrorKey({ error: "server_error", message: "Error getting user email from external provider" })).toBe("no_email");
    expect(linkErrorKey({ errorCode: "provider_email_needs_verification" })).toBe("no_email");
  });
  it("spots expired or used links", () => {
    expect(linkErrorKey({ errorCode: "otp_expired" })).toBe("expired");
    expect(linkErrorKey({ message: "Email link is invalid or has expired" })).toBe("expired");
  });
  it("spots a link opened in another browser", () => {
    expect(linkErrorKey({ errorCode: "bad_code_verifier" })).toBe("other_browser");
    expect(linkErrorKey({ message: "PKCE code verifier not found in storage." })).toBe("other_browser");
  });
  it("falls back to the general message", () => {
    expect(linkErrorKey({})).toBe("auth");
    expect(linkErrorKey({ errorCode: null, message: null })).toBe("auth");
  });
});

describe("loginErrorMessage", () => {
  it("only shows known messages", () => {
    expect(loginErrorMessage("other_browser")).toBe(LOGIN_ERRORS.other_browser);
    expect(loginErrorMessage("toString")).toBeUndefined();
    expect(loginErrorMessage("<script>")).toBeUndefined();
    expect(loginErrorMessage(["auth"])).toBeUndefined();
  });
});

describe("parseLinkFragment", () => {
  it("reads the session Supabase puts after the #", () => {
    expect(parseLinkFragment("#access_token=a.b.c&refresh_token=r1&expires_in=3600&type=magiclink")).toEqual({
      kind: "session",
      accessToken: "a.b.c",
      refreshToken: "r1",
    });
  });
  it("maps an expired or reused link to the expired message", () => {
    expect(
      parseLinkFragment("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"),
    ).toEqual({ kind: "error", key: "expired" });
  });
  it("returns null for an empty or unrelated fragment", () => {
    expect(parseLinkFragment("")).toBeNull();
    expect(parseLinkFragment("#section-2")).toBeNull();
  });
});
