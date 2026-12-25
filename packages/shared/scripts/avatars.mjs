// Rewrites apps/web/public/agents from src/avatars.ts (run after `tsc`): pnpm --filter @academy/shared avatars
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { avatarFiles } from "../dist/avatars.js";

const dir = fileURLToPath(new URL("../../../apps/web/public/agents/", import.meta.url));
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
for (const [name, svg] of Object.entries(avatarFiles())) writeFileSync(dir + name, svg);
