import { mergeConfig } from "vitest/config";
import base from "./vitest.config";

// Checks with the real models (docs/ticket-handover.md, "The check"). Not part of `pnpm test`.
export default mergeConfig(base, { test: { include: ["evals/**/*.eval.ts"], testTimeout: 1_500_000 } });
