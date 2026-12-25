import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AVATAR_KEYS, LOOKS, avatarFiles } from "../src/avatars.js";
import { PERSONA_KEYS } from "../src/personas.js";

const dir = fileURLToPath(new URL("../../../apps/web/public/agents/", import.meta.url));
const files = avatarFiles();

describe("agent profile pictures", () => {
  it("has a picture and an icon for every agent, and one more pair for Ada in the support chat", () => {
    expect(AVATAR_KEYS).toEqual([...PERSONA_KEYS, "ada-support"]);
    for (const k of AVATAR_KEYS) {
      expect(files).toHaveProperty([`${k}.svg`]);
      expect(files).toHaveProperty([`${k}-icon.svg`]);
    }
  });

  it("gives no two agents the same picture or icon", () => {
    const drawings = Object.values(files).map((s) => s.replace(/<title>.*<\/title>/, ""));
    expect(new Set(drawings).size).toBe(drawings.length);
  });

  it("marks every human-like picture as AI, and keeps Ada a robot", () => {
    for (const k of AVATAR_KEYS) {
      const robot = "robot" in LOOKS[k];
      expect(robot, k).toBe(k === "tutor" || k === "ada-support");
      expect(files[`${k}.svg`]!.includes('<g id="ai">'), k).toBe(!robot);
      expect(files[`${k}.svg`]).toMatch(/<title>.*(robot|AI agent).*<\/title>/);
    }
  });

  it("draws complete, self-contained files", () => {
    for (const svg of Object.values(files)) {
      expect(svg).not.toMatch(/NaN|undefined|<script|<image|<text|href/);
      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    }
  });

  it("matches the website's files (run pnpm --filter @academy/shared avatars)", () => {
    expect(readdirSync(dir).sort()).toEqual(Object.keys(files).sort());
    for (const [name, svg] of Object.entries(files)) expect(readFileSync(dir + name, "utf8"), name).toBe(svg);
  });
});
