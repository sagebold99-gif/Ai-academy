import { PERSONAS, PERSONA_KEYS, type PersonaKey } from "./personas.js";

// The agents' profile pictures (docs/automation/avatars.md): original drawings, no photos and no real people.
// Ada is a robot; the other 25 are human-like characters (Rishi, 2026-12-25). An agent still never passes for a person
// (TEAM_RULES in personas.ts): the pages that show an agent say AI beside its name. The pictures carry no AI badge
// (Rishi, 2026-12-25).
//
// Each agent has two files in apps/web/public/agents, written from this file by
// `pnpm --filter @academy/shared avatars`: <key>.svg (the picture: character, role prop, department colour) and
// <key>-icon.svg (the head only, for small sizes). A test fails while the files and this file disagree.
// The website only links to the files; nothing here is sent to the browser.

type Prop = keyof typeof PROPS;
type Common = { bg: readonly [string, string]; accent: string; prop: Prop };
type Robot = Common & { robot: "tutor" | "support" };
type Hair = "side" | "quiff" | "crop" | "curls" | "centre" | "sweep" | "fringe";
type Back = "none" | "long" | "waves" | "bob" | "bun" | "pony" | "curls" | "braid";
type Extra = "glasses" | "roundglasses" | "beard" | "stubble" | "moustache" | "headset" | "earrings";
type Clothes = "suit" | "blazer" | "shirt" | "rollneck" | "kurta";
type Human = Common & {
  skin: keyof typeof SKIN; hair: Hair; back: Back; colour: string; clothes: Clothes; wear: string; mouth: "smile" | "grin";
  extras?: readonly Extra[];
};
type Look = Robot | Human;

/** Ada has a second picture for the support chat: the same robot with a headset. */
export const SUPPORT_AVATAR = "ada-support";
export type AvatarKey = PersonaKey | typeof SUPPORT_AVATAR;
export const AVATAR_KEYS: readonly AvatarKey[] = [...PERSONA_KEYS, SUPPORT_AVATAR];

const INK = "#1c1f3a";
const SHELL = "#fdfdff";
const SHADE = "#dfe3f2";
/** Skin: lit side, shaded side, lips. */
const SKIN = {
  fair: ["#f6d3b5", "#d99f78", "#c4655f"], wheat: ["#eabd94", "#c48a5e", "#b4574f"], tan: ["#d9a276", "#a86f45", "#a04b43"],
  brown: ["#bd8257", "#86532f", "#8c4038"], deep: ["#97623f", "#5f3820", "#74332c"],
} as const;

const ln = (d: string, stroke: string, w = 5) =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const pt = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
const ci = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const re = (x: number, y: number, w: number, h: number, r: number, fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;

const sheet = (inner: string) => re(-26, -32, 52, 64, 7, "#fff") + inner;

/** What each agent holds, drawn around 0,0 in about 64 by 64. `a` is the agent's accent colour. */
const PROPS = {
  clipboard: (a: string) => re(-27, -30, 54, 62, 8, a) + re(-21, -22, 42, 48, 4, "#fff") + re(-12, -36, 24, 12, 5, INK)
    + ln("M-14 -10l4 4 7 -8M-14 8l4 4 7 -8", "#16a34a", 4.5) + ln("M4 -9h11M4 9h11", "#b6bdd6", 4.5),
  compass: (a: string) => ci(0, 0, 32, a) + ci(0, 0, 25, "#fff") + pt("M0 -20L7 0H-7Z", "#ef4444") + pt("M0 20L7 0H-7Z", INK) + ci(0, 0, 3.5, "#fff"),
  stamp: (a: string) => pt("M0 -34L28 -24V-2C28 16 16 28 0 35C-16 28 -28 16 -28 -2V-24Z", a) + ln("M-13 0l9 10 18 -20", "#fff", 8),
  magnifier: (a: string) => ln("M14 14L30 30", INK, 12) + ci(-5, -5, 27, a) + ci(-5, -5, 19, "#e8f4ff") + ln("M-14 -1h18M-14 -10h12", "#8fa3c7", 4.5),
  book: (a: string) => pt("M0 -18C-10 -27 -24 -27 -34 -23V21C-24 17 -10 17 0 26C10 17 24 17 34 21V-23C24 -27 10 -27 0 -18Z", a)
    + pt("M0 -14C-9 -21 -19 -22 -28 -19V14C-19 11 -8 12 0 18C8 12 19 11 28 14V-19C19 -22 9 -21 0 -14Z", "#fff")
    + ln("M0 -13V17", SHADE, 3) + ln("M-20 -8q7 -1 12 2M-20 2q7 -1 12 2M8 -6q6 -3 12 -2M8 4q6 -3 12 -2", "#b6bdd6", 3.5),
  quiz: (a: string) => sheet([-18, 0, 18].map((y, i) => ci(-13, y, 6, i === 1 ? a : SHADE) + ln(`M0 ${y}h16`, "#b6bdd6", 4.5)).join("") + ln("M-16 0l2.5 3 4.5 -5.5", "#fff", 2.5)),
  rubric: (a: string) => sheet([-17, 1].map((y) => ln(`M-15 ${y}h30`, "#b6bdd6", 4.5)).join("")
    + [-13, 0, 13].map((x) => pt(star(x, 18, 7, 3.2), x < 13 ? "#f59e0b" : SHADE)).join("")) + ln("M30 -26L12 2", a, 8) + pt("M8 9l1 -10 8 5Z", INK),
  bulb: (a: string) => pt("M0 -34C-16 -34 -26 -22 -26 -9C-26 3 -17 8 -13 17H13C17 8 26 3 26 -9C26 -22 16 -34 0 -34Z", "#fde047")
    + re(-12, 19, 24, 7, 3, a) + re(-8, 28, 16, 6, 3, INK) + ln("M-8 -8l8 8 8 -8M0 0V15", "#d97706", 4),
  chat: (a: string) => pt("M-22 -30H22A12 12 0 0 1 34 -18V6A12 12 0 0 1 22 18H4L-12 33V18H-22A12 12 0 0 1 -34 6V-18A12 12 0 0 1 -22 -30Z", "#fff") + pt(heart(0, -6, 1.15), a),
  lifebuoy: (a: string) => `<circle r="23" fill="none" stroke="#fff" stroke-width="18"/><circle r="23" fill="none" stroke="${a}" stroke-width="18" stroke-dasharray="18.06 18.06" stroke-dashoffset="9"/><circle r="32.5" fill="none" stroke="${INK}" stroke-opacity=".12" stroke-width="2"/>`,
  medal: (a: string) => pt("M-20 -36H-4L6 -8H-8Z", a) + pt("M20 -36H4L-6 -8H8Z", INK) + ci(0, 11, 23, "#f59e0b") + ci(0, 11, 17, "#fde047") + pt(star(0, 11, 11, 5), "#d97706"),
  signpost: (a: string) => re(-4, -34, 8, 70, 4, INK) + pt("M-24 -28H18L31 -17L18 -6H-24Z", a) + pt("M24 0H-18L-31 11L-18 22H24Z", "#fff"),
  board: (a: string) => re(-34, -28, 68, 48, 6, "#a16207") + re(-28, -22, 56, 36, 3, "#14532d") + ln("M-18 -10h20M-18 0h12", "#fff", 4) + ln("M8 4l5 5 9 -13", "#fde047", 4.5) + ln("M-18 22l-6 13M18 22l6 13", "#a16207", 5) + ci(24, 16, 0, a),
  graded: (a: string) => sheet(ln("M-14 2L-4 -24L6 2M-10 -6H2M10 -14h11M15.5 -19.5v11", a, 5) + ln("M-14 13h28M-14 22h18", "#b6bdd6", 4)),
  newspaper: (a: string) => re(-33, -27, 66, 56, 6, "#fff") + re(-26, -20, 52, 10, 2, INK) + re(-26, -4, 24, 24, 3, a) + ln("M6 -2h19M6 8h19M6 18h12", "#b6bdd6", 4.5),
  calendar: (a: string) => re(-31, -27, 62, 60, 9, "#fff") + pt("M-22 -27H22A9 9 0 0 1 31 -18V-9H-31V-18A9 9 0 0 1 -22 -27Z", a) + ln("M-15 -34v12M15 -34v12", INK, 6)
    + [0, 1].flatMap((r) => [-18, 0, 18].map((x, i) => re(x - 5.5, r * 17 - 1, 11, 11, 3, r === 1 && i === 1 ? a : SHADE))).join(""),
  pen: (a: string) => `<g transform="rotate(38)">${re(-10, -42, 20, 44, 7, a)}${re(-10, -4, 20, 8, 2, "#fde047")}${pt("M-10 5H10L0 35Z", "#fff")}${ln("M0 14V28", INK, 3)}${ci(0, 14, 3, INK)}</g>`,
  palette: (_: string) => pt("M0 -31C-20 -31 -35 -17 -35 1C-35 19 -20 31 -4 31C6 31 6 23 3 17C0 10 5 5 13 5H22C31 5 35 -1 34 -8C31 -22 17 -31 0 -31Z", "#e8c39a")
    + ci(-20, -6, 6.5, "#ef4444") + ci(-7, -19, 6.5, "#f59e0b") + ci(11, -18, 6.5, "#22c55e") + ci(-18, 12, 6.5, "#3b82f6"),
  clapper: (a: string) => re(-32, -8, 64, 40, 6, INK) + `<g transform="rotate(-12 -32 -10)">${re(-32, -25, 64, 15, 3, "#fff")}${pt("M-22 -25h12l-8 15h-12ZM2 -25h12l-8 15h-12ZM26 -25h6v9l-3 6h-11Z", INK)}</g>` + pt("M-8 1V23L12 12Z", a),
  plane: (a: string) => pt("M-34 -4L35 -31L12 30L-3 9Z", "#fff") + pt("M35 -31L-3 9L-7 28L4 17Z", a) + ln("M-30 18l-6 6M-20 26l-6 6", "#fff", 4),
  bubbles: (a: string) => pt("M-24 -32H8A9 9 0 0 1 17 -23V-7A9 9 0 0 1 8 2H-14L-26 13V2A9 9 0 0 1 -33 -7V-23A9 9 0 0 1 -24 -32Z", a)
    + ci(-20, -15, 3.8, "#fff") + ci(-8, -15, 3.8, "#fff") + ci(4, -15, 3.8, "#fff")
    + pt("M-6 -4H26A9 9 0 0 1 35 5V18A9 9 0 0 1 28 27V37L16 27H-6A9 9 0 0 1 -15 18V5A9 9 0 0 1 -6 -4Z", "#fff") + pt(heart(10, 11, 0.72), "#ef4444"),
  chart: (a: string) => re(-33, -31, 66, 62, 9, "#fff") + re(-22, 4, 11, 18, 3, SHADE) + re(-5.5, -7, 11, 29, 3, "#93a5d8") + re(11, -20, 11, 42, 3, a) + ln("M-22 -6L-4 -17L8 -23", "#22c55e", 4),
  tag: (a: string) => pt("M-34 2L-2 -30H24A8 8 0 0 1 32 -22V4L0 36A6 6 0 0 1 -8 36L-34 10A6 6 0 0 1 -34 2Z", a) + ci(18, -16, 6, "#fff")
    + ln("M-15 15L3 -3", "#fff", 5) + ci(-14, 0, 4.5, "#fff") + ci(2, 15, 4.5, "#fff"),
  envelope: (a: string) => re(-35, -24, 70, 50, 8, "#fff") + ln("M-29 -18L0 5L29 -18", a, 5.5) + ci(24, 20, 11, "#ef4444") + pt(heart(24, 20, 0.45), "#fff"),
  rupee: (a: string) => ci(0, 0, 33, "#d97706") + ci(0, 0, 27, "#fde047") + ln("M-11 -15H12M-11 -5H12M-11 -15H-3C9 -15 9 5 -3 5H-10L7 19", "#92400e", 5) + ci(0, 0, 0, a),
  scales: (a: string) => ln("M0 -28V26M-15 29H15M-25 -20H25", "#fff", 6) + ci(0, -29, 5.5, a) + ln("M-25 -20L-35 4M-25 -20L-15 4M25 -20L15 4M25 -20L35 4", "#fff", 2.5)
    + pt("M-38 3H-12C-12 21 -38 21 -38 3Z", a) + pt("M12 3H38C38 21 12 21 12 3Z", a),
  wrench: (a: string) => `<g transform="rotate(40)">${re(-7, -14, 14, 50, 7, a)}${pt("M-20 -30C-20 -38 -14 -43 -7 -45V-30L0 -25L7 -30V-45C14 -43 20 -38 20 -30C20 -18 11 -11 0 -11C-11 -11 -20 -18 -20 -30Z", "#fff")}${ci(0, 28, 3, "#fff")}</g>`,
  guard: (a: string) => pt("M0 -34L28 -24V-2C28 16 16 28 0 35C-16 28 -28 16 -28 -2V-24Z", "#fff") + pt("M0 -26L21 -18V-2C21 12 12 21 0 27C-12 21 -21 12 -21 -2V-18Z", a) + pt(heart(0, -1, 1.05), "#fff"),
} as const;

function n(v: number): string {
  return String(Math.round(v * 100) / 100);
}
function star(x: number, y: number, R: number, r: number): string {
  const p = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const k = i % 2 ? r : R;
    return `${n(x + k * Math.cos(a))} ${n(y + k * Math.sin(a))}`;
  });
  return `M${p.join("L")}Z`;
}
function heart(x: number, y: number, s: number): string {
  const q = (a: number, b: number) => `${n(x + a * s)} ${n(y + b * s)}`;
  return `M${q(0, 14)}C${q(-20, 0)} ${q(-15, -13)} ${q(-7, -13)}C${q(-3, -13)} ${q(0, -10)} ${q(0, -7)}C${q(0, -10)} ${q(3, -13)} ${q(7, -13)}C${q(15, -13)} ${q(20, 0)} ${q(0, 14)}Z`;
}

const BLACK = "#211c22";
const DARK = "#38251f";
const BROWN = "#5a3726";
const GREY = "#8b8f9a";

// One colour family per department, with a different shade for each agent in it.
export const LOOKS: Record<AvatarKey, Look> = {
  // Executive office: indigo to violet
  orchestrator: { bg: ["#4338ca", "#818cf8"], accent: "#f59e0b", prop: "clipboard", skin: "wheat", hair: "side", back: "none", colour: BLACK, clothes: "suit", wear: "#1f2a4d", mouth: "smile", extras: ["stubble"] },
  dispatcher: { bg: ["#4f46e5", "#a5b4fc"], accent: "#4338ca", prop: "compass", skin: "tan", hair: "sweep", back: "pony", colour: DARK, clothes: "blazer", wear: "#3730a3", mouth: "grin" },
  "quality-gate": { bg: ["#5b21b6", "#a78bfa"], accent: "#16a34a", prop: "stamp", skin: "fair", hair: "centre", back: "bun", colour: BROWN, clothes: "blazer", wear: "#1f3b34", mouth: "smile", extras: ["glasses"] },
  auditor: { bg: ["#312e81", "#6366f1"], accent: "#c7a24a", prop: "magnifier", skin: "brown", hair: "side", back: "none", colour: GREY, clothes: "suit", wear: "#4a4540", mouth: "smile", extras: ["glasses", "moustache"] },
  // Academics: teal
  "course-assistant": { bg: ["#0f766e", "#5eead4"], accent: "#0f766e", prop: "book", skin: "wheat", hair: "fringe", back: "bob", colour: BLACK, clothes: "rollneck", wear: "#0f5a55", mouth: "smile" },
  "assessment-designer": { bg: ["#155e75", "#67e8f9"], accent: "#0891b2", prop: "quiz", skin: "tan", hair: "crop", back: "none", colour: BLACK, clothes: "shirt", wear: "#cfe6f5", mouth: "smile", extras: ["roundglasses"] },
  "curriculum-reviewer": { bg: ["#115e59", "#2dd4bf"], accent: "#dc2626", prop: "rubric", skin: "brown", hair: "centre", back: "braid", colour: BLACK, clothes: "kurta", wear: "#9f1239", mouth: "smile", extras: ["roundglasses", "earrings"] },
  // Student success: Ada's own violet, then warm coral
  tutor: { bg: ["#4c3fd6", "#a89bff"], accent: "#6d5dfc", prop: "bulb", robot: "tutor" },
  [SUPPORT_AVATAR]: { bg: ["#4c3fd6", "#7dd3fc"], accent: "#6d5dfc", prop: "chat", robot: "support" },
  "support-desk": { bg: ["#c2410c", "#fdba74"], accent: "#ea580c", prop: "lifebuoy", skin: "tan", hair: "quiff", back: "none", colour: DARK, clothes: "shirt", wear: "#c9d8f5", mouth: "grin", extras: ["headset"] },
  "learner-success": { bg: ["#be123c", "#fda4af"], accent: "#e11d48", prop: "medal", skin: "deep", hair: "curls", back: "none", colour: BLACK, clothes: "shirt", wear: "#fbe3a2", mouth: "grin" },
  "admissions-advisor": { bg: ["#e11d48", "#fdba74"], accent: "#f59e0b", prop: "signpost", skin: "fair", hair: "sweep", back: "waves", colour: BROWN, clothes: "blazer", wear: "#0f5f63", mouth: "grin" },
  // Instructor relations: amber
  "instructor-success": { bg: ["#a16207", "#fde047"], accent: "#ca8a04", prop: "board", skin: "brown", hair: "side", back: "none", colour: BLACK, clothes: "suit", wear: "#3f4a5c", mouth: "grin", extras: ["beard"] },
  "grading-assistant": { bg: ["#b45309", "#fcd34d"], accent: "#dc2626", prop: "graded", skin: "wheat", hair: "centre", back: "long", colour: BLACK, clothes: "kurta", wear: "#1e40af", mouth: "smile", extras: ["glasses"] },
  // Marketing and growth: pink to purple
  scout: { bg: ["#9d174d", "#f9a8d4"], accent: "#db2777", prop: "newspaper", skin: "tan", hair: "crop", back: "none", colour: DARK, clothes: "suit", wear: "#5b2340", mouth: "smile", extras: ["stubble"] },
  planner: { bg: ["#a21caf", "#f0abfc"], accent: "#c026d3", prop: "calendar", skin: "brown", hair: "side", back: "bob", colour: BLACK, clothes: "blazer", wear: "#4c1d6b", mouth: "smile", extras: ["earrings"] },
  writer: { bg: ["#86198f", "#e879f9"], accent: "#f59e0b", prop: "pen", skin: "fair", hair: "fringe", back: "waves", colour: "#74382a", clothes: "rollneck", wear: "#26262e", mouth: "smile", extras: ["roundglasses"] },
  designer: { bg: ["#be185d", "#fbcfe8"], accent: "#e11d48", prop: "palette", skin: "wheat", hair: "sweep", back: "bob", colour: BLACK, clothes: "blazer", wear: "#a11d3f", mouth: "smile" },
  "video-producer": { bg: ["#701a75", "#c084fc"], accent: "#ef4444", prop: "clapper", skin: "brown", hair: "curls", back: "none", colour: BLACK, clothes: "shirt", wear: "#2b2f3a", mouth: "grin", extras: ["stubble"] },
  publisher: { bg: ["#7e22ce", "#93c5fd"], accent: "#7c3aed", prop: "plane", skin: "tan", hair: "fringe", back: "pony", colour: BLACK, clothes: "shirt", wear: "#dfe4fb", mouth: "smile" },
  community: { bg: ["#db2777", "#fda4af"], accent: "#a21caf", prop: "bubbles", skin: "deep", hair: "curls", back: "curls", colour: BLACK, clothes: "blazer", wear: "#86195a", mouth: "grin", extras: ["earrings"] },
  analyst: { bg: ["#6b21a8", "#d8b4fe"], accent: "#9333ea", prop: "chart", skin: "fair", hair: "quiff", back: "none", colour: BLACK, clothes: "suit", wear: "#2f2a4a", mouth: "smile", extras: ["glasses"] },
  "email-marketer": { bg: ["#9333ea", "#f9a8d4"], accent: "#9333ea", prop: "envelope", skin: "wheat", hair: "centre", back: "long", colour: BROWN, clothes: "shirt", wear: "#ece6fb", mouth: "grin" },
  "campaign-manager": { bg: ["#c026d3", "#fdba74"], accent: "#ea580c", prop: "tag", skin: "brown", hair: "fringe", back: "pony", colour: BLACK, clothes: "blazer", wear: "#7c2d5e", mouth: "grin", extras: ["earrings"] },
  // Finance and compliance: green
  "finance-clerk": { bg: ["#166534", "#86efac"], accent: "#16a34a", prop: "rupee", skin: "tan", hair: "centre", back: "bun", colour: BLACK, clothes: "kurta", wear: "#14613a", mouth: "smile", extras: ["earrings"] },
  compliance: { bg: ["#3f6212", "#bef264"], accent: "#65a30d", prop: "scales", skin: "brown", hair: "sweep", back: "long", colour: DARK, clothes: "blazer", wear: "#2a2d2b", mouth: "smile", extras: ["roundglasses"] },
  // Platform operations: slate blue
  reliability: { bg: ["#1e3a8a", "#7dd3fc"], accent: "#0284c7", prop: "wrench", skin: "tan", hair: "crop", back: "none", colour: BLACK, clothes: "shirt", wear: "#a9c8e8", mouth: "smile", extras: ["beard"] },
  "trust-safety": { bg: ["#334155", "#94a3b8"], accent: "#2563eb", prop: "guard", skin: "wheat", hair: "side", back: "pony", colour: BLACK, clothes: "blazer", wear: "#1e3a6e", mouth: "smile" },
};

/** Ada: a round-headed robot, with a graduation cap as the tutor and a headset in the support chat. */
function drawAda(l: Robot): string {
  const a = l.accent;
  const g = "#a5f3fc";
  const cap = pt("M88 72H168V88C150 76 106 76 88 88Z", INK) + pt("M128 34L194 60L128 84L62 60Z", "#2b2f57") + ln("M128 60L180 68V90", "#fde047", 4.5) + ci(180, 95, 6.5, "#fde047");
  const antenna = ln("M128 74V52", INK, 6) + ci(128, 48, 10, a) + ci(125, 45, 3, "#ffffffaa");
  const ears = re(57, 108, 22, 38, 10, a) + re(177, 108, 22, 38, 10, a);
  const face = re(70, 70, 116, 106, 53, "url(#s)") + re(83, 93, 90, 69, 34.5, INK) + ln("M100 101q8 -4 18 -4", "#ffffff47", 4)
    + ln("M96 127q10 -15 20 0M140 127q10 -15 20 0", g, 6.5) + ln("M117 145.4q11 10 22 0", g, 5.5);
  return l.robot === "tutor" ? ears + face + cap : antenna + face + drawHeadset(a, 70, 186, 40);
}
function robotBody(l: Robot): string {
  return re(112, 166, 32, 30, 8, "#b9c0da") + pt("M52 256C52 208 82 190 128 190C174 190 204 208 204 256Z", "url(#s)")
    + pt("M94 256C94 228 104 212 128 212C152 212 162 228 162 256Z", l.accent) + ci(128, 234, 8, "#a5f3fc");
}

/** Band, ear cups and a microphone; x and R are the sides of the head, top is how high the band bends. */
function drawHeadset(a: string, x: number, R: number, top: number): string {
  return ln(`M${x - 4} 118C${x - 6} ${top} ${R + 6} ${top} ${R + 4} 118`, INK, 10) + re(x - 17, 104, 26, 46, 12, a) + re(R - 9, 104, 26, 46, 12, a)
    + re(x - 11, 113, 7, 28, 3.5, "#ffffff66") + ln(`M${x - 3} 150C${x - 2} 174 ${x + 14} 182 ${x + 34} 181`, INK, 6) + re(x + 28, 173, 24, 15, 7.5, a);
}

// The human-like portraits are drawn on a 512 by 512 canvas, lit from the upper left. Hair shapes use a 256 grid (HAIR).
const HAIR = 'transform="translate(28.2 1.5) scale(1.78 1.775)"';
const soft = (body: string, blur: "f2" | "f5" | "f12", opacity: number) => `<g filter="url(#${blur})" opacity="${opacity}">${body}</g>`;
const oval = (x: number, y: number, rx: number, ry: number, fill: string) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
/** Draws the left half again on the right. */
const both = (body: string) => body + `<g transform="matrix(-1 0 0 1 512 0)">${body}</g>`;
const curl = (dots: readonly (readonly [number, number])[], r: number, c: string) =>
  dots.map(([x, y]) => ci(x, y, r, c)).join("")
  + `<g fill="none" stroke="#fff" stroke-opacity=".13" stroke-width="1.6" stroke-linecap="round">${dots.map(([x, y]) => `<path d="M${x - r * 0.6} ${y - r * 0.1}A${r * 0.6} ${r * 0.6} 0 0 1 ${x + r * 0.2} ${y - r * 0.55}M${x - r * 0.2} ${y + r * 0.2}A${r * 0.4} ${r * 0.4} 0 0 1 ${x + r * 0.45} ${y - r * 0.1}"/>`).join("")}</g>`;

const BACKS: Record<Exclude<Back, "none" | "braid" | "curls">, string> = {
  long: "M78 116C74 62 104 46 128 46C152 46 182 62 178 116C178 150 184 184 187 214H69C72 184 78 150 78 116Z",
  waves: "M79 112C73 62 103 46 128 46C153 46 183 62 177 112C188 128 178 142 186 158C197 176 184 192 190 214H66C72 192 59 176 70 158C78 142 68 128 79 112Z",
  bob: "M78 114C74 62 104 46 128 46C152 46 182 62 178 114C180 134 184 148 180 164C170 174 160 172 152 168H104C96 172 86 174 76 164C72 148 76 134 78 114Z",
  bun: "M108 44C106 24 118 20 128 20C138 20 150 24 148 44C146 58 110 58 108 44Z",
  pony: "M152 58C186 48 206 78 199 116C195 142 203 158 190 180C174 170 176 140 178 120C180 98 168 80 152 74Z",
};
const FRONTS: Record<Exclude<Hair, "curls">, string> = {
  side: "M83 116C76 68 103 50 132 51C163 51 181 76 173 116C171 104 168 96 162 90C140 91 114 88 101 78C95 90 87 102 83 116Z",
  quiff: "M83 114C79 90 82 76 91 69C96 45 142 35 165 55C180 65 179 92 173 114C171 101 168 95 164 89C146 82 114 92 97 85C91 92 86 102 83 114Z",
  crop: "M84 112C81 70 104 57 128 57C152 57 175 70 172 112C169 98 164 90 156 85C140 82 116 82 100 85C92 90 87 98 84 112Z",
  centre: "M81 126C76 70 101 49 128 49C155 49 180 70 175 126C172 104 157 90 128 70C99 90 84 104 81 126Z",
  sweep: "M81 126C74 67 104 47 134 49C167 51 183 78 175 128C171 106 160 92 146 73C130 92 106 98 91 102C86 108 83 116 81 126Z",
  fringe: "M80 126C74 68 102 49 128 49C154 49 182 68 176 126C174 112 172 105 168 100C158 96 148 101 138 97C124 102 106 97 88 101C84 106 82 112 80 126Z",
};
/** Where the hair of each front style grows from: strands fan out of this point. */
const PART: Record<Exclude<Hair, "curls">, readonly [number, number]> = {
  side: [100, 62], quiff: [150, 100], crop: [128, 40], centre: [128, 50], sweep: [150, 58], fringe: [128, 40],
};

/** Fine light and dark strands inside a hair shape. */
function strands(id: string, shape: string, lines: readonly string[]): string {
  const g = (odd: number, stroke: string, o: number) =>
    `<path d="${lines.filter((_, i) => i % 2 === odd).join("")}" fill="none" stroke="${stroke}" stroke-opacity="${o}" stroke-width=".8"/>`;
  return `<clipPath id="${id}"><path d="${shape}"/></clipPath><g clip-path="url(#${id})">${g(0, "#fff", 0.07)}${g(1, "#000", 0.2)}</g>`;
}
function drawBack(h: Human): string {
  if (h.back === "none" || h.back === "braid") return "";
  if (h.back === "curls") return `<g ${HAIR}>${curl([[82, 82], [72, 104], [68, 128], [74, 152], [174, 82], [184, 104], [188, 128], [182, 152], [96, 62], [160, 62], [128, 54], [90, 140], [166, 140]], 21, h.colour)}</g>`;
  const d = BACKS[h.back];
  const wave = h.back === "waves" ? 9 : 2;
  const lines = Array.from({ length: 30 }, (_, i) => {
    const x = 62 + i * 4.6;
    return h.back === "bun" ? `M${n(104 + i * 1.7)} 58Q${n(118 + i * 0.7)} 34 ${n(152 - i * 1.7)} 20`
      : h.back === "pony" ? `M150 ${n(56 + i * 0.7)}Q${n(178 + i * 1.1)} ${n(60 + i)} ${n(174 + i * 0.95)} 184`
      : `M${n(128 + (x - 128) * 0.5)} 46C${n(x + wave)} 90 ${n(x - wave)} 130 ${n(x + wave)} 170S${n(x - wave)} 200 ${n(x)} 216`;
  });
  return `<g ${HAIR}>${pt(d, h.colour)}${strands("hb", d, lines)}</g>` + (h.back === "bun" || h.back === "pony" ? "" : soft(oval(256, 300, 92, 90, "#000"), "f12", 0.35));
}
function drawHair(h: Human): string {
  if (h.hair === "curls") {
    return `<g ${HAIR}>${curl([[88, 94], [90, 77], [101, 64], [116, 56], [132, 53], [148, 58], [161, 68], [168, 82], [169, 97], [104, 78], [119, 71], [136, 69], [152, 77]], 12.5, h.colour)}</g>`;
  }
  const d = FRONTS[h.hair];
  const [px, py] = PART[h.hair];
  const lines = Array.from({ length: 64 }, (_, i) => {
    const t = (i / 63) * 2 - 1;
    const x = 128 + t * 56;
    const y = 128 - (1 - Math.abs(t)) * 28;
    return `M${px} ${py}Q${n(px + (x - px) * 0.85)} ${n(py + (y - py) * (h.hair === "crop" || h.hair === "fringe" ? 0.45 : 0.18))} ${n(x)} ${n(y)}`;
  });
  return `<g ${HAIR}>${pt(d, h.colour)}${strands("hf", d, lines)}<g clip-path="url(#hf)">${soft(ln("M92 82C104 62 130 56 156 66", "#fff", 7), "f2", 0.22)}</g></g>`;
}

function drawBust(h: Human): string {
  const w = h.wear;
  const [skin] = SKIN[h.skin];
  const man = h.back === "none";
  const [a, b] = man ? [212, 300] : [222, 290];
  const neck = pt(`M${a} 280V372C${a} 398 ${b} 398 ${b} 372V280Z`, "url(#k)")
    + `<clipPath id="nk"><path d="M${a} 280V372C${a} 398 ${b} 398 ${b} 372V280Z"/></clipPath><g clip-path="url(#nk)">` + soft(pt(`M${a - 4} 296C226 340 286 340 ${b + 4} 296V336C290 366 222 366 ${a - 4} 336Z`, "#3a1606"), "f5", 0.4) + "</g>";
  const body = pt(man ? "M36 512C38 432 92 404 208 368C230 392 282 392 304 368C420 404 474 432 476 512Z" : "M62 512C64 438 112 408 218 372C234 392 278 392 294 372C400 408 448 438 450 512Z", w);
  // Light from the upper left, shade on the right, folds at the arms.
  const form = pt(man ? "M36 512C38 432 92 404 208 368C230 392 282 392 304 368C420 404 474 432 476 512Z" : "M62 512C64 438 112 408 218 372C234 392 278 392 294 372C400 408 448 438 450 512Z", "url(#c)")
    + soft(ln("M118 512C120 480 116 462 108 446M394 512C392 480 396 462 404 446", "#000", 5), "f2", 0.3);
  const lapels = (inner: string) => inner + soft(both(pt("M206 366L170 408L198 424L184 438L252 520L262 500Z", "#000")), "f5", 0.2)
    + both(pt("M208 366L170 404L199 421L184 435L250 512H140V430Z", w) + pt("M208 366L170 404L199 421L184 435L250 512H140V430Z", "url(#c)")
      + ln("M208 368L171 404L199 421L184 435L247 512", "#ffffff38", 2));
  const collar = (fill: string) => soft(both(pt("M210 364L256 402L226 438L188 392Z", "#000")), "f5", 0.3) + both(pt("M212 356C208 368 200 380 190 388L226 432L256 400C238 392 222 378 212 356Z", fill) + ln("M190 388L226 432L256 400", "#00000024", 2));
  switch (h.clothes) {
    case "suit":
      return body + form + pt("M206 368L256 404L306 368L292 512H220Z", "#f7f8fc") + neck + collar("#fff")
        + pt("M244 402H268L274 422L264 432H248L238 422Z", h.accent) + pt("M248 432H264L280 512H232Z", h.accent) + ln("M247 433h18", "#00000040", 3) + ln("M238 470l44 -24M233 500l48 -28", "#ffffff30", 5)
        + lapels("");
    case "blazer":
      return body + form + neck + pt("M218 372L256 470L294 372C300 400 296 450 270 512H242C216 450 212 400 218 372Z", "#fbfaf7") + pt("M221 366C224 400 240 432 256 448C272 432 288 400 291 366C280 392 232 392 221 366Z", skin) + lapels("");
    case "shirt":
      return body + form + neck + ln("M256 404V512", "#00000024", 3) + [432, 466, 500].map((y) => ci(256, y, 3.6, "#0000004d")).join("") + collar(w);
    case "rollneck":
      return body + form + neck + pt(`M${a - 6} 340C230 354 282 354 ${b + 6} 340L${b + 12} 388C290 408 222 408 ${a - 12} 388Z`, w) + pt(`M${a - 6} 340C230 354 282 354 ${b + 6} 340L${b + 12} 388C290 408 222 408 ${a - 12} 388Z`, "url(#c)")
        + soft(ln(`M${a - 8} 390C222 410 290 410 ${b + 8} 390`, "#000", 5), "f2", 0.45) + ln(`M${a - 4} 344C230 358 282 358 ${b + 4} 344`, "#ffffff30", 2.5);
    case "kurta":
      return body + form + neck + pt("M218 366C226 396 246 420 256 446C266 420 286 396 294 366C280 388 232 388 218 366Z", skin)
        + both(ln("M215 362C224 398 246 422 256 450", "#e9c46a", 7)) + ln("M256 450V512", "#e9c46a", 5) + [466, 488].map((y) => ci(256, y, 4, "#fff7df")).join("") + soft(both(ln("M206 372C214 404 238 430 250 458", "#000", 5)), "f2", 0.3);
  }
}

const BEARD = "M183 222C188 254 200 262 224 266C240 258 272 258 288 266C312 262 324 254 329 222C332 262 324 286 310 304C292 330 220 330 202 304C188 286 180 262 183 222Z";
function drawFace(h: Human): string {
  const [skin, shade, lip] = SKIN[h.skin];
  const has = (e: Extra) => h.extras?.includes(e) ?? false;
  const man = h.back === "none";
  const face = man
    ? "M183 200C180 92 332 92 329 200C331 236 328 258 318 280C306 304 282 322 256 322C230 322 206 304 194 280C184 258 181 236 183 200Z"
    : "M185 200C182 92 330 92 327 200C329 236 322 262 307 284C294 304 274 320 256 320C238 320 218 304 205 284C190 262 183 236 185 200Z";
  const brow = h.colour === GREY ? "#6d7079" : h.colour;
  const eye = pt("M208 219C214 206 233 203 241 220C232 228 216 228 208 219Z", "#fbf8f5") + ci(225.5, 215.5, 8.6, "#4a2c1a") + ci(225.5, 215.5, 8.6, "url(#i)") + ci(225.5, 215.5, 4, "#120b08")
    + soft(pt("M208 217C214 204 233 202 241 219C232 211 216 210 208 217Z", "#000"), "f2", 0.3)
    + ln("M207 219C214 205 233 203 242 220", "#22130f", man ? 3 : 3.8) + (man ? "" : ln("M208 218L202 213", "#22130f", 2.4)) + ln("M213 226Q225 230 237 225", shade, 1.6) + ln("M210 208C218 199 232 199 240 207", shade, 2);
  const eyebrow = man ? "M201 199C211 185 231 184 246 192L245 199C231 194 213 194 203 203Z" : "M202 197C212 186 230 184 244 192L243 196C230 191 214 191 203 200Z";
  const mouth = h.mouth === "grin"
    ? pt("M226 280C240 277 248 277 256 279C264 277 272 277 286 280C280 304 232 304 226 280Z", lip) + pt("M231 282C246 285 266 285 281 282C276 296 236 296 231 282Z", "#fffdfa") + ln("M224 279Q227 282 229 283M288 279Q285 282 283 283", shade, 2.4)
    : pt("M229 281C241 281 249 279 256 282C263 279 271 281 283 281C272 301 240 301 229 281Z", lip) + ln("M225 278C238 291 274 291 287 278", "#4a1713", 2.4) + soft(oval(256, 293, 11, 2.4, "#fff"), "f2", 0.35);
  const beard = (o: number) => `<g clip-path="url(#fc)">${soft(pt(BEARD, brow), "f2", o)}</g>`;
  const glasses = (inner: string, stroke: string) => soft(both(inner.replace("/>", ` transform="translate(3 7)" fill="none" stroke="#000" stroke-width="5"/>`)), "f2", 0.22)
    + both(inner.replace("/>", ` fill="#ffffff1f" stroke="${stroke}" stroke-width="5"/>`) + ln("M194 214L182 210", stroke, 5) + pt("M206 204L222 201L208 228L201 224Z", "#ffffff2b")) + ln("M246 214Q256 207 266 214", stroke, 5);
  return both(oval(181, 224, 11, 20, "url(#k)") + ln("M177 214q8 6 4 20", shade, 2.5)) + (has("earrings") ? both(ci(180, 250, 5.5, "#e9b949") + ci(178.5, 248.5, 1.8, "#fff6d6")) : "")
    // Hair behind the temples, so no background shows between face and hair.
    + (h.hair === "curls" ? "" : pt("M181 212V180C181 88 331 88 331 180V212Z", h.colour))
    + `<clipPath id="fc"><path d="${face}"/></clipPath>` + pt(face, "url(#k)")
    + `<g clip-path="url(#fc)">${soft(pt("M330 130H300C322 190 322 270 262 326H330Z", shade), "f12", 0.75)}${soft(oval(232, 176, 34, 18, "#fff"), "f12", 0.32)}${soft(both(oval(212, 256, 18, 12, "#e0554a")), "f12", man ? 0.22 : 0.42)}${soft(ln("M176 176C190 130 322 130 336 176", "#2a1008", 26), "f12", 0.55)}</g>`
    + (has("beard") ? beard(0.94) : "") + (has("stubble") ? beard(0.27) : "")
    + soft(both(oval(226, 208, 17, 8, shade)), "f5", 0.5) + both(eye) + ci(222.5, 212, 2.4, "#fff") + ci(283.5, 212, 2.4, "#fff") + both(pt(eyebrow, brow))
    // Nose: shaded side, light on the bridge and tip, nostrils.
    + soft(pt("M262 212C264 236 276 252 274 264C268 270 260 268 256 268Z", shade), "f5", 0.7) + soft(ln("M254 214V252", "#fff", 6), "f5", 0.36) + soft(oval(254, 256, 6, 4, "#fff"), "f2", 0.3)
    + both(ln("M243 252Q236 262 244 265", shade, 2.6) + ln("M246 267Q250 264 253 267", "#4b2415", 2.6)) + soft(oval(256, 306, 16, 3, shade), "f2", 0.55)
    + (has("moustache") ? pt("M256 272C246 266 228 270 218 288C232 288 246 284 256 280C266 284 280 288 294 288C284 270 266 266 256 272Z", "#a2a5ae") : "") + mouth
    + (has("moustache") ? ln("M232 280Q244 274 252 275M280 280Q268 274 260 275", "#ffffff66", 2) : "")
    + (has("glasses") ? glasses(`<rect x="196" y="199" width="50" height="38" rx="11"/>`, "#23252f") : "") + (has("roundglasses") ? glasses(`<circle cx="222" cy="217" r="24"/>`, "#8a5a2b") : "");
}

function drawExtras(h: Human): string {
  const braid = h.back !== "braid" ? "" : `<g ${HAIR}>${([[82, 148, 9], [79, 163, 10], [78, 179, 10], [80, 195, 9.5], [83, 210, 8.5]] as const).map(([x, y, r]) => ci(x, y, r, h.colour) + ln(`M${x - r * 0.6} ${y - 3}q${r * 0.6} 7 ${r * 1.2} 0`, "#ffffff2b", 1.4)).join("")}${re(77, 217, 12, 5, 2.5, "#e9c46a")}${pt("M78 222H89L87 238H81Z", h.colour)}</g>`;
  const headset = !h.extras?.includes("headset") ? "" : ln("M178 214C166 60 346 60 334 214", "#23252f", 12) + ln("M184 160C196 88 316 88 328 160", "#ffffff33", 3)
    + re(160, 194, 30, 62, 14, "#23252f") + re(322, 194, 30, 62, 14, "#23252f") + re(165, 206, 7, 36, 3.5, "#ffffff40") + ln("M176 254C176 292 198 306 224 306", "#23252f", 6) + re(216, 298, 26, 15, 7.5, "#23252f");
  return braid + headset;
}

function humanDefs(h: Human): string {
  const [skin, shade] = SKIN[h.skin];
  const blur = (id: string, d: number) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="560" height="560"><feGaussianBlur stdDeviation="${d}"/></filter>`;
  return `<radialGradient id="k" gradientUnits="userSpaceOnUse" cx="226" cy="190" r="170"><stop stop-color="${skin}"/><stop offset=".55" stop-color="${skin}"/><stop offset="1" stop-color="${shade}"/></radialGradient>`
    + `<linearGradient id="c" x1="0" y1="0" x2="1" y2=".6"><stop stop-color="#fff" stop-opacity=".2"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient>`
    + `<radialGradient id="i" cx=".5" cy=".8" r=".6"><stop stop-color="#a8683a"/><stop offset="1" stop-color="#4a2c1a" stop-opacity="0"/></radialGradient>`
    + `<radialGradient id="l" cx=".34" cy=".26" r=".8"><stop stop-color="#fff" stop-opacity=".5"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></radialGradient>`
    + blur("f2", 1.6) + blur("f5", 5) + blur("f12", 12);
}
const drawHuman = (h: Human) => `<g transform="translate(-15.4 -30.7) scale(1.06)">${drawBack(h)}<g transform="translate(-30.7 -61.4) scale(1.12)">${drawBust(h)}</g>${drawFace(h)}${drawHair(h)}${drawExtras(h)}</g>`;

/** Rounds computed coordinates, so the files stay small and the same on every machine. */
const num = (s: string) => s.replace(/\d+\.\d{3,}/g, (v) => n(Number(v)));
const svg = (view: string, label: string, body: string, l: Look) =>
  num(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" role="img"><title>${label}</title><defs>`
    + `<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${l.bg[0]}"/><stop offset="1" stop-color="${l.bg[1]}"/></linearGradient>`
    + ("robot" in l ? `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset=".5" stop-color="${SHELL}"/><stop offset="1" stop-color="${SHADE}"/></linearGradient>` : humanDefs(l))
    + `</defs>${body}</svg>\n`);

function title(key: AvatarKey): string {
  if (key === SUPPORT_AVATAR) return "Ada, AI support assistant (a drawn robot)";
  const p = PERSONAS[key];
  return "robot" in LOOKS[key] ? `${p.name}, ${p.role} (a drawn robot)` : `${p.name}, ${p.role} (an AI agent, drawn character)`;
}

/** The profile picture: character, role prop and department colour. Everything that matters is inside the circle crop. */
export function avatarPicture(key: AvatarKey): string {
  const l = LOOKS[key];
  if ("robot" in l) {
    return svg("0 0 256 256", title(key), re(0, 0, 256, 256, 0, "url(#b)")
      + `<circle cx="128" cy="128" r="104" fill="#fff" fill-opacity=".13"/><circle cx="128" cy="128" r="78" fill="#fff" fill-opacity=".12"/>`
      + robotBody(l) + drawAda(l) + `<g transform="translate(190 188)"><circle r="42" fill="${INK}" fill-opacity=".16"/>${PROPS[l.prop](l.accent)}</g>`, l);
  }
  return svg("0 0 512 512", title(key), re(0, 0, 512, 512, 0, "url(#b)") + re(0, 0, 512, 512, 0, "url(#l)") + drawHuman(l)
    + `<g transform="translate(394 390)"><circle r="54" fill="#fff"/><circle r="49" fill="${l.bg[0]}"/><g transform="scale(.94)">${PROPS[l.prop](l.accent)}</g></g>`, l);
}

/** The profile icon: the head only, larger, so it still reads at 20 to 40 pixels. */
export function avatarIcon(key: AvatarKey): string {
  const l = LOOKS[key];
  if ("robot" in l) return svg("40 26 176 176", title(key), re(40, 26, 176, 176, 0, "url(#b)") + drawAda(l), l);
  return svg("96 64 320 320", title(key), re(0, 0, 512, 512, 0, "url(#b)") + re(0, 0, 512, 512, 0, "url(#l)") + drawHuman(l), l);
}

/** Every file in apps/web/public/agents, by name. */
export function avatarFiles(): Record<string, string> {
  return Object.fromEntries(AVATAR_KEYS.flatMap((k) => [[`${k}.svg`, avatarPicture(k)], [`${k}-icon.svg`, avatarIcon(k)]]));
}
