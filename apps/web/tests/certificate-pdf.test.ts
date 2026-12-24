import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VerifiedCertificate } from "@/lib/lms/scoring";

const verifyCertificate = vi.fn();
vi.mock("@/lib/lms/certificates", () => ({ verifyCertificate }));
vi.mock("@/lib/env", () => ({ publicEnv: { NEXT_PUBLIC_SITE_URL: "https://shipaiacademy.com" } }));

const { GET } = await import("@/app/(site)/certificates/[code]/pdf/route");
const { canDrawCertificatePdf, fitLines } = await import("@/lib/lms/certificate-pdf");

const code = "AIA-7KQM-4XHD-9P2R";
const cert = {
  code, recipient_name: "Aarav Mehta", course_title: "Shipping RAG to Production", course_slug: null,
  instructor_name: "Rishi Panchal", score_pct: 92, issued_at: "2026-12-24T10:00:00Z", revoked: false, revoked_at: null,
} as unknown as VerifiedCertificate;
const get = (c: string) => GET(new Request("https://shipaiacademy.com/x"), { params: Promise.resolve({ code: c }) });

beforeEach(() => vi.stubEnv("LEGAL_NAME", "Boldsage Pvt Ltd"));
afterEach(() => { vi.unstubAllEnvs(); verifyCertificate.mockReset(); });

describe("certificate PDF download", () => {
  it("downloads a one-page PDF that is never cached", async () => {
    verifyCertificate.mockResolvedValue(cert);
    const res = await get(code);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="AI-Academy-Certificate-${code}.pdf"`);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = Buffer.from(await res.arrayBuffer()).toString("latin1");
    expect(body.startsWith("%PDF-")).toBe(true);
    expect(body.match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1);
  });

  it("refuses unknown, malformed and revoked codes", async () => {
    verifyCertificate.mockResolvedValue(null);
    expect((await get(code)).status).toBe(404);
    verifyCertificate.mockClear();
    expect((await get("../../etc/passwd")).status).toBe(404);
    expect(verifyCertificate).not.toHaveBeenCalled();
    verifyCertificate.mockResolvedValue({ ...cert, revoked: true });
    expect((await get(code)).status).toBe(410);
  });

  it("draws Devanagari names and sends other scripts to the page", async () => {
    verifyCertificate.mockResolvedValue({ ...cert, recipient_name: "प्रिया शर्मा" });
    expect((await get(code)).status).toBe(200);
    const tamil = { ...cert, recipient_name: "பிரியா" };
    expect(await canDrawCertificatePdf(tamil)).toBe(false);
    verifyCertificate.mockResolvedValue(tamil);
    const res = await get(code);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/certificates/${code}`);
  });
});

describe("fitLines", () => {
  const measure = (t: string, s: number) => t.length * s;
  it("keeps one line, then splits evenly, then shrinks", () => {
    expect(fitLines("ab cd", 10, 100, measure)).toEqual({ lines: ["ab cd"], size: 10 });
    expect(fitLines("aaaa bbbb cccc dddd", 10, 100, measure)).toEqual({ lines: ["aaaa bbbb", "cccc dddd"], size: 10 });
    expect(fitLines("a".repeat(20), 10, 100, measure)).toEqual({ lines: ["a".repeat(20)], size: 5 });
  });
});
