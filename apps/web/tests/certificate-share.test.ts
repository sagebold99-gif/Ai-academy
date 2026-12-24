import { describe, expect, it } from "vitest";
import {
  certificateDisplayUrl,
  certificateUrl,
  courseTitleSize,
  issueYearMonth,
  linkedInAddToProfileUrl,
  linkedInShareUrl,
  nameSize,
} from "@/lib/lms/certificate-share";

const code = "AIA-7KQM-4XHD-9P2R";

describe("certificateUrl", () => {
  it("joins the site address and the code", () => {
    expect(certificateUrl("https://shipaiacademy.com", code)).toBe(`https://shipaiacademy.com/certificates/${code}`);
    expect(certificateUrl("https://shipaiacademy.com/", code)).toBe(`https://shipaiacademy.com/certificates/${code}`);
    expect(certificateDisplayUrl(certificateUrl("https://shipaiacademy.com", code))).toBe(`shipaiacademy.com/certificates/${code}`);
  });
});

describe("issueYearMonth", () => {
  it("uses India time", () => {
    // 20:00 UTC on 31 Dec is 1:30 AM on 1 Jan in India.
    expect(issueYearMonth("2026-12-31T20:00:00Z")).toEqual({ year: 2027, month: 1 });
    expect(issueYearMonth("2026-12-24T10:00:00Z")).toEqual({ year: 2026, month: 12 });
  });
});

describe("LinkedIn links", () => {
  it("fills the add-certification form", () => {
    const url = new URL(
      linkedInAddToProfileUrl({ courseTitle: "Shipping RAG to Production", issuedAt: "2026-12-24T10:00:00Z", code, url: `https://shipaiacademy.com/certificates/${code}` }),
    );
    expect(url.origin + url.pathname).toBe("https://www.linkedin.com/profile/add");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      startTask: "CERTIFICATION_NAME",
      name: "Shipping RAG to Production",
      organizationName: "AI Academy",
      issueYear: "2026",
      issueMonth: "12",
      certUrl: `https://shipaiacademy.com/certificates/${code}`,
      certId: code,
    });
  });

  it("shares the verify page", () => {
    expect(linkedInShareUrl("https://shipaiacademy.com/certificates/A B")).toBe(
      "https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fshipaiacademy.com%2Fcertificates%2FA%20B",
    );
  });
});

describe("type sizes", () => {
  it("get smaller for long text", () => {
    expect(nameSize("Aarav Mehta")).toBeGreaterThan(nameSize("Venkata Subrahmanya Lakshmi Narasimha Rao"));
    expect(courseTitleSize("Shipping RAG to Production")).toBeGreaterThan(courseTitleSize("A very long course title that goes on and on about agents and evals"));
  });
});
