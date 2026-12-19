import { describe, expect, it } from "vitest";
import { LOGIN_ERRORS, linkErrorKey, loginErrorMessage, providerEnabledFromSettings } from "@/lib/auth/sign-in";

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

describe("linkErrorKey", () => {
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
