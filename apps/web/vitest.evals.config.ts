import { defineConfig } from "vitest/config";
import base from "./vitest.config";

// Checks with the real models (docs/ticket-handover.md, "The check"). Not part of `pnpm test`.
export default defineConfig({ resolve: base.resolve, test: { include: ["evals/**/*.eval.ts"], environment: "node", testTimeout: 1_500_000 } });
