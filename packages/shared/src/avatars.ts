import { PERSONAS, PERSONA_KEYS, type PersonaKey } from "./personas.js";

// The agents' profile pictures (docs/automation/avatars.md): one drawn robot per agent, original art, no photos.
// They are robots on purpose: an agent never passes for a person (TEAM_RULES in personas.ts).
//
// Each agent has two files in apps/web/public/agents, written from this file by
// `pnpm --filter @academy/shared avatars`: <key>.svg (the picture: robot, role prop, department colour) and
// <key>-icon.svg (the head only, for small sizes). A test fails while the files and this file disagree.
// The website only links to the files; nothing here is sent to the browser.

type Head = "square" | "wide" | "round" | "tall" | "dome" | "bean";
type Eyes = "round" | "happy" | "calm" | "wink" | "wide" | "glasses" | "monocle";
type Mouth = "smile" | "open" | "small" | "flat";
type Ears = "discs" | "bolts" | "fins" | "headset";
type Top =
  | "antenna" | "twin" | "star" | "rays" | "gradcap" | "explorer" | "beret" | "postcap" | "hardhat" | "visor"
  | "bun" | "dish" | "sprout" | "crest" | "cap" | "bow" | "tuft" | "none";
type Prop = keyof typeof PROPS;
type Look = { bg: readonly [string, string]; accent: string; glow: string; head: Head; eyes: Eyes; mouth: Mouth; ears: Ears; top: Top; prop: Prop };

/** Ada has a second picture for the support chat: the same robot with a headset. */
export const SUPPORT_AVATAR = "ada-support";
export type AvatarKey = PersonaKey | typeof SUPPORT_AVATAR;
export const AVATAR_KEYS: readonly AvatarKey[] = [...PERSONA_KEYS, SUPPORT_AVATAR];

const INK = "#1c1f3a";
const SHELL = "#fdfdff";
const SHADE = "#dfe3f2";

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
  envelope: (a: string) => re(-35, -24, 70, 50, 8, "#fff") + ln("M-29 -18L0 5L29 -18", a, 5.5) + ci(24, 20, 11, "#ef4444") + pt(heart(24, 20, 0.45), "#fff"),
  rupee: (a: string) => ci(0, 0, 33, "#d97706") + ci(0, 0, 27, "#fde047") + ln("M-11 -15H12M-11 -5H12M-11 -15H-3C9 -15 9 5 -3 5H-10L7 19", "#92400e", 5) + ci(0, 0, 0, a),
  scales: (a: string) => ln("M0 -28V26M-15 29H15M-25 -20H25", INK, 6) + ci(0, -29, 5.5, a) + ln("M-25 -20L-35 4M-25 -20L-15 4M25 -20L15 4M25 -20L35 4", INK, 2.5)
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

// One colour family per department, with a different shade for each agent in it.
const ADA = { accent: "#6d5dfc", glow: "#a5f3fc", head: "round", eyes: "happy", mouth: "smile" } as const;
export const LOOKS: Record<AvatarKey, Look> = {
  // Executive office: indigo to violet
  orchestrator: { bg: ["#4338ca", "#818cf8"], accent: "#f59e0b", glow: "#a5f3fc", head: "square", eyes: "calm", mouth: "smile", ears: "discs", top: "star", prop: "clipboard" },
  dispatcher: { bg: ["#4f46e5", "#a5b4fc"], accent: "#4338ca", glow: "#fde68a", head: "wide", eyes: "round", mouth: "small", ears: "fins", top: "twin", prop: "compass" },
  "quality-gate": { bg: ["#5b21b6", "#a78bfa"], accent: "#16a34a", glow: "#bbf7d0", head: "tall", eyes: "glasses", mouth: "flat", ears: "bolts", top: "bun", prop: "stamp" },
  auditor: { bg: ["#312e81", "#6366f1"], accent: "#c7a24a", glow: "#e0e7ff", head: "dome", eyes: "monocle", mouth: "small", ears: "discs", top: "tuft", prop: "magnifier" },
  // Academics: teal
  "course-assistant": { bg: ["#0f766e", "#5eead4"], accent: "#0f766e", glow: "#99f6e4", head: "bean", eyes: "round", mouth: "smile", ears: "discs", top: "sprout", prop: "book" },
  "assessment-designer": { bg: ["#155e75", "#67e8f9"], accent: "#0891b2", glow: "#a5f3fc", head: "square", eyes: "wide", mouth: "flat", ears: "bolts", top: "antenna", prop: "quiz" },
  "curriculum-reviewer": { bg: ["#115e59", "#2dd4bf"], accent: "#dc2626", glow: "#fef3c7", head: "round", eyes: "glasses", mouth: "smile", ears: "fins", top: "bun", prop: "rubric" },
  // Student success: Ada's own violet, then warm coral
  tutor: { ...ADA, bg: ["#4c3fd6", "#a89bff"], ears: "discs", top: "gradcap", prop: "bulb" },
  [SUPPORT_AVATAR]: { ...ADA, bg: ["#4c3fd6", "#7dd3fc"], ears: "headset", top: "antenna", prop: "chat" },
  "support-desk": { bg: ["#c2410c", "#fdba74"], accent: "#ea580c", glow: "#fed7aa", head: "wide", eyes: "happy", mouth: "open", ears: "headset", top: "tuft", prop: "lifebuoy" },
  "learner-success": { bg: ["#be123c", "#fda4af"], accent: "#e11d48", glow: "#fde68a", head: "round", eyes: "happy", mouth: "open", ears: "bolts", top: "rays", prop: "medal" },
  "admissions-advisor": { bg: ["#e11d48", "#fdba74"], accent: "#e11d48", glow: "#fecdd3", head: "bean", eyes: "wink", mouth: "smile", ears: "discs", top: "bow", prop: "signpost" },
  // Instructor relations: amber
  "instructor-success": { bg: ["#a16207", "#fde047"], accent: "#ca8a04", glow: "#fef08a", head: "square", eyes: "round", mouth: "smile", ears: "fins", top: "cap", prop: "board" },
  "grading-assistant": { bg: ["#b45309", "#fcd34d"], accent: "#dc2626", glow: "#fde68a", head: "tall", eyes: "glasses", mouth: "smile", ears: "discs", top: "bow", prop: "graded" },
  // Marketing and growth: pink to purple
  scout: { bg: ["#9d174d", "#f9a8d4"], accent: "#db2777", glow: "#fbcfe8", head: "wide", eyes: "wide", mouth: "small", ears: "bolts", top: "explorer", prop: "newspaper" },
  planner: { bg: ["#a21caf", "#f0abfc"], accent: "#c026d3", glow: "#f5d0fe", head: "round", eyes: "calm", mouth: "smile", ears: "fins", top: "twin", prop: "calendar" },
  writer: { bg: ["#86198f", "#e879f9"], accent: "#f59e0b", glow: "#fbcfe8", head: "bean", eyes: "wink", mouth: "smile", ears: "discs", top: "tuft", prop: "pen" },
  designer: { bg: ["#be185d", "#fbcfe8"], accent: "#e11d48", glow: "#fde68a", head: "round", eyes: "round", mouth: "smile", ears: "bolts", top: "beret", prop: "palette" },
  "video-producer": { bg: ["#701a75", "#c084fc"], accent: "#ef4444", glow: "#a5f3fc", head: "square", eyes: "wide", mouth: "open", ears: "headset", top: "none", prop: "clapper" },
  publisher: { bg: ["#7e22ce", "#93c5fd"], accent: "#a5b4fc", glow: "#bfdbfe", head: "dome", eyes: "round", mouth: "smile", ears: "fins", top: "dish", prop: "plane" },
  community: { bg: ["#db2777", "#fda4af"], accent: "#a21caf", glow: "#fecdd3", head: "wide", eyes: "happy", mouth: "open", ears: "discs", top: "bow", prop: "bubbles" },
  analyst: { bg: ["#6b21a8", "#d8b4fe"], accent: "#9333ea", glow: "#bbf7d0", head: "tall", eyes: "glasses", mouth: "flat", ears: "bolts", top: "antenna", prop: "chart" },
  "email-marketer": { bg: ["#9333ea", "#f9a8d4"], accent: "#9333ea", glow: "#f5d0fe", head: "bean", eyes: "happy", mouth: "smile", ears: "fins", top: "postcap", prop: "envelope" },
  // Finance and compliance: green
  "finance-clerk": { bg: ["#166534", "#86efac"], accent: "#16a34a", glow: "#bbf7d0", head: "square", eyes: "calm", mouth: "smile", ears: "discs", top: "visor", prop: "rupee" },
  compliance: { bg: ["#3f6212", "#bef264"], accent: "#65a30d", glow: "#ecfccb", head: "dome", eyes: "glasses", mouth: "small", ears: "fins", top: "bun", prop: "scales" },
  // Platform operations: slate blue
  reliability: { bg: ["#1e3a8a", "#7dd3fc"], accent: "#0284c7", glow: "#bae6fd", head: "square", eyes: "round", mouth: "smile", ears: "bolts", top: "hardhat", prop: "wrench" },
  "trust-safety": { bg: ["#334155", "#94a3b8"], accent: "#2563eb", glow: "#bfdbfe", head: "tall", eyes: "calm", mouth: "smile", ears: "discs", top: "crest", prop: "guard" },
};

/** Head box per shape: x, y, width, height, corner radius. All are centred on x = 128. */
type Box = readonly [number, number, number, number, number];
const HEADS: Record<Head, Box> = {
  square: [70, 76, 116, 98, 30],
  wide: [62, 82, 132, 90, 42],
  round: [70, 70, 116, 106, 53],
  tall: [76, 68, 104, 108, 34],
  dome: [68, 72, 120, 102, 50],
  bean: [66, 78, 124, 96, 48],
};

function drawEars(l: Look, [x, , w]: Box): string {
  const R = x + w;
  switch (l.ears) {
    case "discs": return re(x - 13, 108, 22, 38, 10, l.accent) + re(R - 9, 108, 22, 38, 10, l.accent);
    case "bolts": return re(x - 10, 114, 16, 26, 5, SHADE) + ci(x - 12, 127, 9, l.accent) + re(R - 6, 114, 16, 26, 5, SHADE) + ci(R + 12, 127, 9, l.accent);
    case "fins": return pt(`M${x + 6} 106L${x - 17} 96V142L${x + 6} 148Z`, l.accent) + pt(`M${R - 6} 106L${R + 17} 96V142L${R - 6} 148Z`, l.accent);
    case "headset": return "";
  }
}

/** Drawn over the head: band, ear cups and a microphone. */
function drawHeadset(l: Look, [x, y, w]: Box): string {
  if (l.ears !== "headset") return "";
  const R = x + w;
  return ln(`M${x - 4} 118C${x - 6} ${y - 30} ${R + 6} ${y - 30} ${R + 4} 118`, INK, 10)
    + re(x - 17, 104, 26, 46, 12, l.accent) + re(R - 9, 104, 26, 46, 12, l.accent)
    + re(x - 11, 113, 7, 28, 3.5, "#ffffff66") + ln(`M${x - 3} 150C${x - 2} 174 ${x + 14} 182 ${x + 34} 181`, INK, 6) + re(x + 28, 173, 24, 15, 7.5, l.accent);
}

function drawTop(l: Look, [, y]: Box): string {
  const a = l.accent;
  const stem = ln(`M128 ${y + 4}V${y - 18}`, INK, 6);
  switch (l.top) {
    case "none": return "";
    case "antenna": return stem + ci(128, y - 22, 10, a) + ci(125, y - 25, 3, "#ffffffaa");
    case "star": return stem + pt(star(128, y - 24, 17, 8), a);
    case "twin": return ln(`M108 ${y + 6}L98 ${y - 16}M148 ${y + 6}L158 ${y - 16}`, INK, 6) + ci(97, y - 19, 8.5, a) + ci(159, y - 19, 8.5, a);
    case "rays": return [-56, -28, 0, 28, 56].map((d) => `<g transform="rotate(${d} 128 122)">${re(123, y - 24, 10, 20, 5, "#fde047")}</g>`).join("");
    case "gradcap": return pt(`M88 ${y + 2}H168V${y + 18}C150 ${y + 6} 106 ${y + 6} 88 ${y + 18}Z`, INK) + pt(`M128 ${y - 36}L194 ${y - 10}L128 ${y + 14}L62 ${y - 10}Z`, "#2b2f57") + ln(`M128 ${y - 10}L180 ${y - 2}V${y + 20}`, "#fde047", 4.5) + ci(180, y + 25, 6.5, "#fde047");
    case "explorer": return `<ellipse cx="128" cy="${y + 8}" rx="80" ry="12" fill="#a87b45"/>` + pt(`M84 ${y + 6}C84 ${y - 44} 172 ${y - 44} 172 ${y + 6}Z`, "#d6a86a") + pt(`M84 ${y + 6}L86 ${y - 9}H170L172 ${y + 6}Z`, INK);
    case "beret": return `<g transform="rotate(-9 128 ${y})"><ellipse cx="122" cy="${y - 1}" rx="62" ry="22" fill="${a}"/>${re(90, y + 8, 74, 10, 5, INK)}${ln(`M124 ${y - 21}l4 -10`, a, 6)}</g>`;
    case "postcap": return pt(`M82 ${y + 4}C74 ${y - 34} 182 ${y - 34} 174 ${y + 4}Z`, "#4c1d95") + re(80, y + 1, 96, 11, 5, "#fde047") + pt(`M88 ${y + 11}H168C164 ${y + 25} 92 ${y + 25} 88 ${y + 11}Z`, INK) + re(116, y - 18, 24, 15, 3, "#fff") + ln(`M118 ${y - 16}l10 7 10 -7`, "#4c1d95", 2.5);
    case "hardhat": return pt(`M78 ${y + 12}C78 ${y - 42} 178 ${y - 42} 178 ${y + 12}Z`, "#fbbf24") + re(66, y + 7, 124, 12, 6, "#f59e0b") + re(119, y - 34, 18, 42, 8, "#fde68a");
    case "visor": return ln(`M80 ${y + 24}C92 ${y - 2} 164 ${y - 2} 176 ${y + 24}`, INK, 9) + pt(`M72 ${y + 24}C96 ${y + 8} 160 ${y + 8} 184 ${y + 24}C172 ${y + 36} 84 ${y + 36} 72 ${y + 24}Z`, "#22c55ed9");
    case "bun": return ci(128, y - 9, 19, a) + ln(`M116 ${y - 13}q12 -10 24 0`, "#ffffff80", 4) + ln(`M112 ${y + 5}h32`, INK, 6);
    case "dish": return ln(`M128 ${y + 4}V${y - 8}`, INK, 6) + pt(`M100 ${y - 30}C104 ${y - 4} 152 ${y - 4} 156 ${y - 30}Z`, a) + ln(`M128 ${y - 26}V${y - 34}`, INK, 4) + ci(128, y - 37, 5, "#fde047");
    case "sprout": return ln(`M128 ${y + 4}V${y - 14}`, "#15803d", 6) + pt(`M128 ${y - 12}C106 ${y - 10} 98 ${y - 24} 98 ${y - 34}C118 ${y - 36} 128 ${y - 26} 128 ${y - 12}Z`, "#4ade80") + pt(`M128 ${y - 12}C150 ${y - 10} 158 ${y - 24} 158 ${y - 34}C138 ${y - 36} 128 ${y - 26} 128 ${y - 12}Z`, "#86efac");
    case "crest": return pt(`M114 ${y + 10}C108 ${y - 40} 148 ${y - 40} 142 ${y + 10}Z`, a) + pt(star(128, y - 9, 9, 4), "#fff");
    case "cap": return pt(`M82 ${y + 12}C82 ${y - 34} 174 ${y - 34} 174 ${y + 12}Z`, a) + pt(`M160 ${y + 1}H194C206 ${y + 1} 206 ${y + 12} 194 ${y + 12}H150Z`, "#854d0e") + ci(128, y - 23, 5, "#854d0e");
    case "bow": return pt(`M150 ${y + 4}L124 ${y - 14}V${y + 20}ZM150 ${y + 4}L176 ${y - 14}V${y + 20}Z`, a) + ci(150, y + 4, 7.5, "#fff");
    case "tuft": return ln(`M128 ${y + 4}C126 ${y - 10} 116 ${y - 16} 106 ${y - 15}M128 ${y + 4}C128 ${y - 14} 132 ${y - 22} 140 ${y - 26}M128 ${y + 4}C132 ${y - 6} 144 ${y - 10} 154 ${y - 7}`, a, 8);
  }
}

function drawFace(l: Look, [x, y, w, h, r]: Box): string {
  const g = l.glow;
  const fy = y + 23;
  const fh = h - 37;
  const L = 106;
  const R = 150;
  const e = fy + fh * 0.42;
  const eyes: Record<Eyes, string> = {
    round: ci(L, e, 9.5, g) + ci(R, e, 9.5, g),
    wide: ci(L, e, 12.5, g) + ci(R, e, 12.5, g) + ci(L + 2, e, 5.5, INK) + ci(R + 2, e, 5.5, INK),
    happy: ln(`M${L - 10} ${n(e + 5)}q10 -15 20 0M${R - 10} ${n(e + 5)}q10 -15 20 0`, g, 6.5),
    calm: re(L - 6.5, e - 10.5, 13, 21, 6.5, g) + re(R - 6.5, e - 10.5, 13, 21, 6.5, g),
    wink: ci(L, e, 10, g) + ln(`M${R - 10} ${n(e + 3)}q10 -10 20 0`, g, 6.5),
    glasses: ci(L, e, 8, g) + ci(R, e, 8, g)
      + `<g fill="none" stroke="${SHELL}" stroke-width="4.5"><circle cx="${L}" cy="${n(e)}" r="16.5"/><circle cx="${R}" cy="${n(e)}" r="16.5"/><path d="M${L + 16.5} ${n(e)}h${R - L - 33}"/></g>`,
    monocle: ci(L, e, 9, g) + ci(R, e, 9, g) + `<circle cx="${R}" cy="${n(e)}" r="17" fill="none" stroke="${l.accent}" stroke-width="5"/>` + ln(`M${R + 12} ${n(e + 13)}q8 10 5 24`, l.accent, 3),
  };
  const m = fy + fh * 0.76;
  const mouth: Record<Mouth, string> = {
    smile: ln(`M117 ${n(m)}q11 10 22 0`, g, 5.5),
    open: pt(`M115 ${n(m - 3)}H141C141 ${n(m + 14)} 115 ${n(m + 14)} 115 ${n(m - 3)}Z`, g),
    small: ln(`M123 ${n(m + 2)}q5 4 10 0`, g, 5.5),
    flat: ln(`M119 ${n(m + 2)}h18`, g, 5.5),
  };
  return re(x + 13, fy, w - 26, fh, Math.min(r * 0.72, fh / 2), INK)
    + `<path d="M${x + 30} ${fy + 8}q8 -4 18 -4" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="4" stroke-linecap="round"/>`
    + eyes[l.eyes] + mouth[l.mouth];
}

function drawHead(l: Look): string {
  const b = HEADS[l.head];
  const [x, y, w, h, r] = b;
  // Hats sit over the head; antennas and the like stand behind it.
  const over = ["gradcap", "explorer", "beret", "postcap", "hardhat", "visor", "cap", "bow", "crest"].includes(l.top);
  const top = drawTop(l, b);
  return (over ? "" : top) + drawEars(l, b) + re(x, y, w, h, r, "url(#s)") + drawFace(l, b) + drawHeadset(l, b) + (over ? top : "");
}

/** Rounds computed coordinates, so the files stay small and the same on every machine. */
const num = (s: string) => s.replace(/\d+\.\d{3,}/g, (v) => n(Number(v)));
const svg = (view: string, label: string, body: string, l: Look) =>
  num(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" role="img"><title>${label}</title><defs>`
    + `<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${l.bg[0]}"/><stop offset="1" stop-color="${l.bg[1]}"/></linearGradient>`
    + `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset=".5" stop-color="${SHELL}"/><stop offset="1" stop-color="${SHADE}"/></linearGradient></defs>`
    + `${body}</svg>\n`);

function title(key: AvatarKey): string {
  const p = key === SUPPORT_AVATAR ? { name: "Ada", role: "AI support assistant" } : PERSONAS[key];
  return `${p.name}, ${p.role} (a drawn robot)`;
}

/** The profile picture: robot, role prop and department colour. Everything that matters is inside the circle crop. */
export function avatarPicture(key: AvatarKey): string {
  const l = LOOKS[key];
  const body = re(0, 0, 256, 256, 0, "url(#b)")
    + `<circle cx="128" cy="128" r="104" fill="#fff" fill-opacity=".13"/><circle cx="128" cy="128" r="78" fill="#fff" fill-opacity=".12"/>`
    + re(112, 166, 32, 30, 8, "#b9c0da")
    + pt("M52 256C52 208 82 190 128 190C174 190 204 208 204 256Z", "url(#s)")
    + pt("M94 256C94 228 104 212 128 212C152 212 162 228 162 256Z", l.accent) + ci(128, 234, 8, l.glow)
    + drawHead(l)
    + `<g transform="translate(190 188)"><circle r="42" fill="${INK}" fill-opacity=".16"/>${PROPS[l.prop](l.accent)}</g>`;
  return svg("0 0 256 256", title(key), body, l);
}

/** The profile icon: the head only, larger, so it still reads at 20 to 40 pixels. */
export function avatarIcon(key: AvatarKey): string {
  const l = LOOKS[key];
  return svg("40 26 176 176", title(key), re(40, 26, 176, 176, 0, "url(#b)") + drawHead(l), l);
}

/** Every file in apps/web/public/agents, by name. */
export function avatarFiles(): Record<string, string> {
  return Object.fromEntries(AVATAR_KEYS.flatMap((k) => [[`${k}.svg`, avatarPicture(k)], [`${k}-icon.svg`, avatarIcon(k)]]));
}
