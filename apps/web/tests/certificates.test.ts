import { describe, expect, it } from "vitest";
import {
  certificateCode,
  gradingSchema,
  leaderboardOptInSchema,
  leaderboardToggleSchema,
  revokeCertificateSchema,
} from "@/lib/validation/builder";

const uuid = "11111111-1111-4111-8111-111111111111";
const base = {
  courseId: uuid,
  weight_quizzes: "20",
  weight_assignments: "30",
  weight_exams: "50",
  pass_pct: "60",
  require_all_lessons: "true",
  require_exams_passed: "false",
  certificates_enabled: "true",
};

describe("gradingSchema", () => {
  it("parses form values", () => {
    expect(gradingSchema.parse(base)).toMatchObject({ weight_exams: 50, pass_pct: 60, require_all_lessons: true, require_exams_passed: false });
  });
  it("needs weights that add up to 100", () => {
    expect(gradingSchema.safeParse({ ...base, weight_exams: "40" }).success).toBe(false);
    expect(gradingSchema.safeParse({ ...base, weight_quizzes: "-10", weight_exams: "80" }).success).toBe(false);
    expect(gradingSchema.safeParse({ ...base, weight_quizzes: "0", weight_assignments: "0", weight_exams: "100" }).success).toBe(true);
  });
});

describe("certificateCode", () => {
  it("normalises case and rejects look-alike letters", () => {
    expect(certificateCode.parse(" aia-abcd-efgh-jk23 ")).toBe("AIA-ABCD-EFGH-JK23");
    expect(certificateCode.safeParse("AIA-ABCD-EFGH-JKL0").success).toBe(false); // 0 is not used
    expect(certificateCode.safeParse("AIA-ABCD-EFGH-IJKL").success).toBe(false); // I is not used
    expect(certificateCode.safeParse("AIA-ABCD-EFGH").success).toBe(false);
  });
});

describe("revokeCertificateSchema", () => {
  it("needs a reason to revoke, not to restore", () => {
    expect(revokeCertificateSchema.safeParse({ certificateId: uuid, revoked: "true", reason: "" }).success).toBe(false);
    expect(revokeCertificateSchema.parse({ certificateId: uuid, revoked: "true", reason: "Issued in error" }).revoked).toBe(true);
    expect(revokeCertificateSchema.parse({ certificateId: uuid, revoked: "false" }).revoked).toBe(false);
  });
});

describe("leaderboard schemas", () => {
  it("takes only true or false", () => {
    expect(leaderboardOptInSchema.parse({ show: "true" }).show).toBe(true);
    expect(leaderboardOptInSchema.parse({ show: "false" }).show).toBe(false);
    expect(leaderboardOptInSchema.safeParse({ show: "on" }).success).toBe(false);
    expect(leaderboardOptInSchema.safeParse({}).success).toBe(false);
    expect(leaderboardToggleSchema.parse({ courseId: uuid, enabled: "false" }).enabled).toBe(false);
    expect(leaderboardToggleSchema.safeParse({ courseId: "x", enabled: "true" }).success).toBe(false);
  });
});
