import type { CodingTestCase } from "@/lib/database.types";

/** The program for one test: before + the learner's code + after. Used by the browser's sample run and the marking. */
export const programFor = (test: CodingTestCase, code: string) => [test.before, code, test.after].filter((p) => p?.trim()).join("\n") + "\n";
