import { describe, expect, it } from "vitest";
import { legalDetails } from "@/lib/legal";

describe("legalDetails", () => {
  it("falls back to the academy name and shows nothing that isn't set", () => {
    expect(legalDetails({})).toEqual({
      name: "AI Academy", address: null, email: null, phone: null, grievanceOfficer: null, jurisdiction: "the courts in India",
    });
  });
  it("takes the business details from env, trimmed", () => {
    const d = legalDetails({
      LEGAL_NAME: "  Example Learning  ", LEGAL_ADDRESS: "12 MG Road,\n Pune 411001", SUPPORT_EMAIL: "help@example.com",
      SUPPORT_PHONE: "+91 98765 43210", GRIEVANCE_OFFICER: "A. Person", JURISDICTION_CITY: "Pune",
    });
    expect(d).toEqual({
      name: "Example Learning", address: "12 MG Road, Pune 411001", email: "help@example.com", phone: "+91 98765 43210",
      grievanceOfficer: "A. Person", jurisdiction: "the courts at Pune, India",
    });
  });
  it("drops values that don't look right instead of printing them", () => {
    const d = legalDetails({ SUPPORT_EMAIL: "not an email", SUPPORT_PHONE: "call me", LEGAL_NAME: "<script>" });
    expect(d.email).toBeNull();
    expect(d.phone).toBeNull();
    expect(d.name).toBe("AI Academy");
  });
});
