import { describe, expect, it } from "vitest";
import { skillBand, startCheckSchema, submitCheckSchema } from "@/lib/validation/career";

const id = "11111111-1111-4111-8111-111111111111";
const submit = (answers: unknown) => submitCheckSchema.safeParse({ checkId: id, answers: typeof answers === "string" ? answers : JSON.stringify(answers) }).success;

describe("soft-skills check input", () => {
  it("needs both boxes ticked", () => {
    expect(startCheckSchema.safeParse({ consent: "yes", adult: "yes" }).success).toBe(true);
    for (const bad of [{}, { consent: "yes" }, { adult: "yes" }, { consent: "no", adult: "yes" }]) expect(startCheckSchema.safeParse(bad).success).toBe(false);
  });
  it("accepts a best and a different worst, and nothing else", () => {
    expect(submit([{ id, best: "a", worst: "d" }])).toBe(true);
    for (const bad of [[], [{ id, best: "a", worst: "a" }], [{ id, best: "a" }], [{ id: "x", best: "a", worst: "b" }], "not json", ""]) expect(submit(bad)).toBe(false);
  });
});

describe("skill bands", () => {
  it("follows the plan's points: 0 to 3, 4 to 6, 7 and 8", () => {
    expect([0, 3, 4, 6, 7, 8].map((p) => skillBand(p).label)).toEqual(["Start here", "Start here", "Building", "Building", "Solid", "Solid"]);
  });
});
