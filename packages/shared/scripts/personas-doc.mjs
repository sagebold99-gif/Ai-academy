// Rewrites docs/automation/personas.md from src/personas.ts (run after `tsc`): pnpm --filter @academy/shared personas:doc
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { personasMarkdown } from "../dist/personas.js";

writeFileSync(fileURLToPath(new URL("../../../docs/automation/personas.md", import.meta.url)), personasMarkdown() + "\n");
