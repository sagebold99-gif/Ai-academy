import { wrapText } from "@academy/shared/brand";
import { VIDEO } from "@academy/shared/video";
import type { ResearchVideo, Scene } from "./plan.js";

/**
 * Animated scenes for Research Shorts, drawn as one SVG per frame (sharp turns each into pixels, FFmpeg encodes).
 * Everything sits inside the areas Instagram and YouTube leave free, and above the word captions (y 1290 to 1430).
 */
export type Brand = { academyName: string; color: string; accent: string };
export const DEFAULT_BRAND: Brand = { academyName: "AI Academy", color: "#4F46E5", accent: "#22D3EE" };

const W = VIDEO.width;
const H = VIDEO.height;
const L = 90; // left edge of text
const R = W - 170; // right edge of text (the apps put buttons to the right)
const FONT = "Inter, DejaVu Sans, Liberation Sans, Arial, sans-serif";
const HL = "#FACC15";

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
const back = (x: number) => {
  const c = 1.70158;
  const v = clamp(x) - 1;
  return 1 + (c + 1) * v * v * v + c * v * v;
};
/** 0 to 1 as local time moves from `start` to `start + len`. */
const at = (t: number, start: number, len: number) => ease((t - start) / len);
const f1 = (n: number) => n.toFixed(1);

function text(x: number, y: number, s: string, o: { size: number; weight?: number; fill?: string; opacity?: number; anchor?: string; spacing?: number }): string {
  return `<text x="${f1(x)}" y="${f1(y)}" font-size="${o.size}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? "#ffffff"}" fill-opacity="${(o.opacity ?? 1).toFixed(3)}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.spacing ? ` letter-spacing="${o.spacing}"` : ""}>${xml(s)}</text>`;
}

/** Lines that slide in one after another. */
function revealLines(lines: string[], t: number, o: { x: number; y: number; step: number; size: number; weight?: number; start?: number; gap?: number; fill?: string }): string {
  return lines
    .map((l, i) => {
      const p = at(t, (o.start ?? 0.15) + i * (o.gap ?? 0.18), 0.45);
      return `<g transform="translate(${f1((1 - p) * -40)},0)">${text(o.x, o.y + i * o.step, l, { size: o.size, weight: o.weight ?? 700, fill: o.fill, opacity: p })}</g>`;
    })
    .join("");
}

function label(s: string, t: number, y: number, brand: Brand): string {
  const p = at(t, 0.05, 0.4);
  return [
    `<rect x="${L}" y="${y - 34}" width="${f1(8 + p * 60)}" height="8" rx="4" fill="${brand.accent}"/>`,
    text(L, y + 26, s, { size: 34, weight: 800, fill: brand.accent, opacity: p, spacing: 4 }),
  ].join("");
}

function background(t: number, brand: Brand): string {
  const dy = (t * 14) % 60;
  const dots: string[] = [];
  for (let y = -60 + dy; y < H; y += 60) for (let x = 30; x < W; x += 60) dots.push(`M${x} ${f1(y)}h2v2h-2z`);
  const bx = 880 + 70 * Math.sin(t * 0.35);
  const by = 520 + 60 * Math.cos(t * 0.27);
  const cx = 160 + 60 * Math.cos(t * 0.31);
  const cy = 1520 + 50 * Math.sin(t * 0.23);
  return [
    `<defs>`,
    `<linearGradient id="bg" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#0b1022"/><stop offset="1" stop-color="#05070f"/></linearGradient>`,
    `<radialGradient id="glowA"><stop offset="0" stop-color="${brand.color}" stop-opacity="0.55"/><stop offset="1" stop-color="${brand.color}" stop-opacity="0"/></radialGradient>`,
    `<radialGradient id="glowB"><stop offset="0" stop-color="${brand.accent}" stop-opacity="0.22"/><stop offset="1" stop-color="${brand.accent}" stop-opacity="0"/></radialGradient>`,
    `<linearGradient id="hi" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${brand.color}"/><stop offset="1" stop-color="${brand.accent}"/></linearGradient>`,
    `<linearGradient id="card" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${brand.color}" stop-opacity="0.95"/><stop offset="1" stop-color="#1e1b4b" stop-opacity="0.95"/></linearGradient>`,
    `</defs>`,
    `<rect width="${W}" height="${H}" fill="url(#bg)"/>`,
    `<circle cx="${f1(bx)}" cy="${f1(by)}" r="520" fill="url(#glowA)"/>`,
    `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="460" fill="url(#glowB)"/>`,
    `<path d="${dots.join("")}" fill="#ffffff" fill-opacity="0.07"/>`,
  ].join("");
}

function header(v: ResearchVideo, topicLabel: string, brand: Brand): string {
  const chipW = Math.min(R - L - 200, 36 + topicLabel.length * 19);
  return [
    text(L, 262, brand.academyName.toUpperCase(), { size: 32, weight: 800, spacing: 3 }),
    text(R, 262, `arXiv ${v.paper.id}`, { size: 28, weight: 500, fill: "#94a3b8", anchor: "end" }),
    `<rect x="${L}" y="292" width="${chipW}" height="54" rx="27" fill="#ffffff" fill-opacity="0.10" stroke="${brand.accent}" stroke-opacity="0.6" stroke-width="2"/>`,
    text(L + 20, 329, topicLabel, { size: 28, weight: 700, fill: "#e2e8f0" }),
  ].join("");
}

function progressDots(n: number, i: number, p: number, brand: Brand): string {
  const parts: string[] = [];
  let x = R - (56 + (n - 1) * 14 + (n - 1) * 12);
  for (let k = 0; k < n; k++) {
    const w = k === i ? 56 : 14;
    parts.push(`<rect x="${x}" y="312" width="${w}" height="14" rx="7" fill="${k < i ? brand.accent : "#ffffff"}" fill-opacity="${k === i ? 0.35 : k < i ? 0.9 : 0.25}"/>`);
    if (k === i) parts.push(`<rect x="${x}" y="312" width="${f1(14 + 42 * p)}" height="14" rx="7" fill="${brand.accent}"/>`);
    x += w + 12;
  }
  return parts.join("");
}

function hook(s: Extract<Scene, { kind: "hook" }>, v: ResearchVideo, t: number, brand: Brand): string {
  const lines = wrapText(s.headline, 17, 4);
  let wi = 0;
  const words = lines
    .map((line, li) => {
      const spans = line.split(" ").map((w) => {
        const p = at(t, 0.25 + wi++ * 0.07, 0.35);
        return `<tspan fill-opacity="${p.toFixed(3)}">${xml(w)}</tspan>`;
      });
      const rise = (1 - at(t, 0.25 + li * 0.2, 0.6)) * 30;
      return `<text x="${L}" y="${f1(560 + li * 100 + rise)}" font-size="86" font-weight="800" fill="#ffffff" xml:space="preserve">${spans.join(" ")}</text>`;
    })
    .join("");
  const metaY = 560 + lines.length * 100 + 30;
  const org = v.paper.org ? `${v.paper.org} · ` : "";
  const meta = text(L, metaY, `${org}${fmtDate(v.paper.published)}`, { size: 34, weight: 500, fill: "#cbd5e1", opacity: at(t, 0.9, 0.5) });
  // A page whose lines draw themselves: "a new paper".
  const py = Math.max(metaY + 90, 960);
  const page = at(t, 0.5, 0.5);
  const lineParts: string[] = [];
  for (let k = 0; k < 5; k++) {
    const p = at(t, 0.9 + k * 0.18, 0.5);
    const w = (k === 0 ? 150 : k === 4 ? 110 : 190) * p;
    lineParts.push(`<rect x="${L + 34}" y="${py + 40 + k * 34}" width="${f1(w)}" height="12" rx="6" fill="${k === 0 ? brand.accent : "#ffffff"}" fill-opacity="${k === 0 ? 0.9 : 0.5}"/>`);
  }
  const tag = text(L + 300, py + 110, "NEW PAPER", { size: 40, weight: 800, fill: HL, opacity: at(t, 1.1, 0.4), spacing: 3 });
  return [
    words,
    meta,
    `<g opacity="${page.toFixed(3)}" transform="translate(0,${f1((1 - page) * 40)})"><rect x="${L}" y="${py}" width="250" height="230" rx="22" fill="#ffffff" fill-opacity="0.08" stroke="#ffffff" stroke-opacity="0.25" stroke-width="3"/>${lineParts.join("")}</g>`,
    tag,
  ].join("");
}

function problem(s: Extract<Scene, { kind: "problem" }>, t: number, brand: Brand): string {
  const lines = wrapText(s.text, 24, 5);
  const pulse = 1 + 0.05 * Math.sin(t * 4);
  const q = at(t, 0.6, 0.6);
  const cy = 480 + lines.length * 82 + 220;
  return [
    label("THE PROBLEM", t, 450, brand),
    revealLines(lines, t, { x: L, y: 580, step: 82, size: 66, start: 0.2, gap: 0.22 }),
    `<g opacity="${(q * 0.9).toFixed(3)}" transform="translate(${W / 2 - 80},${f1(Math.min(cy, 1080))}) scale(${f1(pulse * q)})">`,
    `<circle r="120" fill="none" stroke="${brand.accent}" stroke-width="6" stroke-opacity="0.7"/>`,
    `<circle r="${f1(120 + 40 * ((t * 0.8) % 1))}" fill="none" stroke="${brand.accent}" stroke-width="3" stroke-opacity="${f1(0.5 * (1 - ((t * 0.8) % 1)))}"/>`,
    `<text y="48" font-size="150" font-weight="800" fill="#ffffff" text-anchor="middle">?</text></g>`,
  ].join("");
}

function card(x: number, y: number, w: number, h: number, labelText: string, body: string, o: { fill: string; fillOpacity?: number; labelFill: string; stroke: string; opacity: number }): string {
  const lines = wrapText(body, 28, 3);
  return [
    `<g opacity="${o.opacity.toFixed(3)}">`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="30" fill="${o.fill}" fill-opacity="${o.fillOpacity ?? 1}" stroke="${o.stroke}" stroke-width="3"/>`,
    text(x + 40, y + 70, labelText.toUpperCase(), { size: 30, weight: 800, fill: o.labelFill, spacing: 3 }),
    ...lines.map((l, i) => text(x + 40, y + 140 + i * 60, l, { size: 48, weight: 700 })),
    `</g>`,
  ].join("");
}

function compare(s: Extract<Scene, { kind: "compare" }>, t: number, dur: number, brand: Brand): string {
  const a = at(t, 0.15, 0.6);
  const bStart = Math.max(0.7, dur * 0.42);
  const b = at(t, bStart, 0.6);
  const vs = back((t - (bStart - 0.35)) / 0.45);
  const w = R - L + 40;
  return [
    label("WHAT'S NEW", t, 450, brand),
    `<g transform="translate(${f1((1 - a) * -120)},0)">${card(L - 20, 520, w, 300, s.before.label, s.before.text, { fill: "#ffffff", fillOpacity: 0.06, labelFill: "#94a3b8", stroke: "#475569", opacity: a * (1 - 0.35 * b) })}</g>`,
    `<g transform="translate(${W / 2 - 80},900) scale(${f1(Math.max(0, vs))})"><circle r="56" fill="${brand.accent}"/><text y="16" font-size="44" font-weight="900" fill="#05070f" text-anchor="middle">VS</text></g>`,
    `<g transform="translate(${f1((1 - b) * 140)},0)">${card(L - 20, 980, w, 300, s.after.label, s.after.text, { fill: "url(#card)", labelFill: brand.accent, stroke: brand.accent, opacity: b })}</g>`,
  ].join("");
}

function steps(s: Extract<Scene, { kind: "steps" }>, t: number, dur: number, brand: Brand): string {
  const n = s.steps.length;
  const slot = Math.max(0.5, (dur * 0.8) / n);
  const top = 520;
  const h = n > 3 ? 150 : 170;
  const gap = n > 3 ? 36 : 56;
  const parts: string[] = [label("HOW IT WORKS", t, 450, brand)];
  s.steps.forEach((st, i) => {
    const start = 0.15 + i * slot;
    const p = at(t, start, 0.5);
    const active = t >= start && (i === n - 1 || t < start + slot);
    const y = top + i * (h + gap);
    const lines = wrapText(st, 29, 3);
    if (i > 0) {
      const lp = at(t, start - 0.25, 0.3);
      parts.push(`<rect x="${L + 56}" y="${y - gap}" width="6" height="${f1(gap * lp)}" rx="3" fill="${brand.accent}" fill-opacity="0.8"/>`);
    }
    parts.push(
      `<g opacity="${p.toFixed(3)}" transform="translate(${f1((1 - p) * 60)},0)">`,
      `<rect x="${L - 20}" y="${y}" width="${R - L + 40}" height="${h}" rx="28" fill="${active ? "url(#card)" : "#ffffff"}" fill-opacity="${active ? 1 : 0.06}" stroke="${active ? brand.accent : "#475569"}" stroke-width="3"/>`,
      `<circle cx="${L + 59}" cy="${y + h / 2}" r="40" fill="${active ? brand.accent : "#1e293b"}"/>`,
      text(L + 59, y + h / 2 + 15, String(i + 1), { size: 44, weight: 900, fill: active ? "#05070f" : "#ffffff", anchor: "middle" }),
      ...lines.map((l, k) => text(L + 130, y + h / 2 + 15 - (lines.length - 1) * 23 + k * 46, l, { size: lines.length > 2 ? 38 : 42, weight: 700 })),
      `</g>`,
    );
  });
  return parts.join("");
}

function fmtValue(v: number, target: number): string {
  const dec = (String(target).split(".")[1] ?? "").length;
  return v.toFixed(Math.min(dec, 2));
}

function chart(s: Extract<Scene, { kind: "chart" }>, t: number, dur: number, brand: Brand): string {
  const titleLines = wrapText(s.title, 34, 2);
  const max = Math.max(...s.bars.map((b) => Math.abs(b.value)), 1e-9);
  const top = 560 + (titleLines.length - 1) * 54;
  const row = s.bars.length > 4 ? 118 : 138;
  const track = R - L - 150;
  const parts: string[] = [
    label("THE RESULT", t, 450, brand),
    revealLines(titleLines, t, { x: L, y: 540, step: 54, size: 44, weight: 700, start: 0.1, gap: 0.12, fill: "#e2e8f0" }),
  ];
  s.bars.forEach((b, i) => {
    const y = top + 50 + i * row;
    const hi = i === s.highlight;
    const start = 0.4 + i * Math.min(0.35, (dur * 0.35) / s.bars.length);
    const p = at(t, start, 1.1);
    const w = Math.max(0, (Math.abs(b.value) / max) * track * p);
    const show = text(L, y, b.label, { size: 34, weight: hi ? 800 : 500, fill: hi ? "#ffffff" : "#cbd5e1", opacity: at(t, start - 0.2, 0.3) });
    parts.push(
      show,
      `<rect x="${L}" y="${y + 18}" width="${track}" height="52" rx="26" fill="#ffffff" fill-opacity="0.06"/>`,
      hi ? `<rect x="${L - 6}" y="${y + 12}" width="${f1(w + 12)}" height="64" rx="32" fill="${brand.accent}" fill-opacity="${f1(0.25 + 0.1 * Math.sin(t * 5))}"/>` : "",
      `<rect x="${L}" y="${y + 18}" width="${f1(Math.max(w, p > 0 ? 52 : 0))}" height="52" rx="26" fill="${hi ? "url(#hi)" : "#475569"}"/>`,
      text(L + Math.max(w, 52) + 18, y + 58, `${fmtValue(b.value * p, b.value)}${s.unit}`, { size: 38, weight: 800, fill: hi ? HL : "#e2e8f0", opacity: p > 0 ? 1 : 0 }),
    );
  });
  if (s.note) {
    const noteLines = wrapText(s.note, 40, 2);
    const y = top + 50 + s.bars.length * row + 20;
    parts.push(...noteLines.map((l, i) => text(L, y + i * 42, l, { size: 32, weight: 500, fill: "#94a3b8", opacity: at(t, Math.min(2.4, dur * 0.5), 0.6) })));
  }
  return parts.join("");
}

function takeaway(s: Extract<Scene, { kind: "takeaway" }>, v: ResearchVideo, t: number, dur: number, brand: Brand): string {
  const lines = wrapText(s.text, 27, 6);
  const endStart = Math.max(1.2, dur * 0.5);
  const e = at(t, endStart, 0.6);
  const y = Math.min(580 + (lines.length - 1) * 72 + 70, 1000);
  return [
    label("WHY IT MATTERS", t, 450, brand),
    revealLines(lines, t, { x: L, y: 580, step: 72, size: 58, start: 0.15, gap: 0.2 }),
    `<g opacity="${e.toFixed(3)}" transform="translate(0,${f1((1 - e) * 50)})">`,
    `<rect x="${L - 20}" y="${y}" width="${R - L + 40}" height="230" rx="30" fill="#ffffff" fill-opacity="0.07" stroke="${brand.accent}" stroke-opacity="0.7" stroke-width="3"/>`,
    text(L + 20, y + 70, "READ THE PAPER", { size: 28, weight: 800, fill: brand.accent, spacing: 3 }),
    text(L + 20, y + 128, `arxiv.org/abs/${v.paper.id}`, { size: 44, weight: 700 }),
    text(L + 20, y + 186, "Follow for AI research in 60 seconds", { size: 32, weight: 500, fill: "#cbd5e1" }),
    `</g>`,
  ].join("");
}

function fmtDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Scene boundaries from the voice-over: each scene runs from halfway through the pause before it to halfway after. */
export function sceneBounds(spans: readonly { start: number; end: number }[], total: number): number[] {
  if (!spans.length) return [0, total];
  const cuts = spans.slice(1).map((s, i) => (spans[i]!.end + s.start) / 2);
  return [0, ...cuts, total];
}

/** One frame at time `t` (seconds) as SVG. */
export function frameSvg(v: ResearchVideo, bounds: readonly number[], t: number, topicLabel: string, brand: Brand = DEFAULT_BRAND): string {
  const scenes = v.plan.scenes;
  let i = 0;
  while (i < scenes.length - 1 && t >= bounds[i + 1]!) i++;
  const s0 = bounds[i]!;
  const dur = Math.max(0.5, bounds[i + 1]! - s0);
  const lt = t - s0;
  const s = scenes[i]!;
  const enter = at(lt, 0, 0.3);
  const exit = i === scenes.length - 1 ? 1 : 1 - at(lt, dur - 0.22, 0.22);
  const body =
    s.kind === "hook" ? hook(s, v, lt, brand)
    : s.kind === "problem" ? problem(s, lt, brand)
    : s.kind === "compare" ? compare(s, lt, dur, brand)
    : s.kind === "steps" ? steps(s, lt, dur, brand)
    : s.kind === "chart" ? chart(s, lt, dur, brand)
    : takeaway(s, v, lt, dur, brand);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`,
    background(t, brand),
    header(v, topicLabel, brand),
    `<g opacity="${Math.min(enter, exit).toFixed(3)}" transform="translate(0,${f1((1 - enter) * 24)})">${body}</g>`,
    progressDots(scenes.length, i, clamp(lt / dur), brand),
    `</svg>`,
  ].join("");
}
