import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { create, type Font } from "fontkit";
import PDFDocument from "pdfkit";
import { courseTitleSize, nameSize } from "@/lib/lms/certificate-share";
import { encodeQr, qrSvgPath } from "@/lib/qr";
import type { VerifiedCertificate } from "@/lib/lms/scoring";
import { formatDate } from "@/lib/locale";

/**
 * The certificate as a PDF file: one A4 landscape page, vector artwork, selectable text.
 *
 * It mirrors components/lms/certificate-document.tsx and uses the same 1123 x 794 px sheet, scaled to points, so a
 * change to one layout belongs in both. Drawing it directly keeps a headless browser out of the server.
 */
const SHEET_W = 1123;
const A4 = { width: 841.89, height: 595.28 };
const SCALE = A4.width / SHEET_W;
const LEFT = 90; // 34 inner border + 56 padding
const RIGHT = SHEET_W - LEFT;
const CENTER = SHEET_W / 2;

const PAPER = "#fbf9f4";
const INK = "#1c1b2e";
const MUTED = "#5b5a6e";
const ACCENT = "#3730a3";
const SAFFRON = "#F4A51C"; // the logo's prompt colour (docs/brand.md)
const RULE = "#c9c4b5";


const FONT_FILES = {
  serif: "CormorantGaramond-SemiBoldItalic.ttf",
  sans: "Geist-Regular.ttf",
  medium: "Geist-Medium.ttf",
  semibold: "Geist-SemiBold.ttf",
  mono: "GeistMono-Regular.ttf",
  devanagari: "NotoSerifDevanagari-SemiBold.ttf",
} as const;
type FontName = keyof typeof FONT_FILES;
type Fonts = Record<FontName, Font>;

let fontsPromise: Promise<Fonts> | undefined;
/** Parsed once per server process. A failed read is not kept, so the next request tries again. */
function loadFonts(): Promise<Fonts> {
  fontsPromise ??= Promise.all(
    // process.cwd() is apps/web in dev, on Vercel and in the standalone server; next.config.ts ships the files.
    Object.entries(FONT_FILES).map(async ([name, file]) => [name, create(await readFile(path.join(process.cwd(), "src/assets/fonts", file))) as Font]),
  )
    .then((entries) => Object.fromEntries(entries) as Fonts)
    .catch((e) => {
      fontsPromise = undefined;
      throw e;
    });
  return fontsPromise;
}

function covers(font: Font, text: string): boolean {
  return [...text].every((ch) => font.hasGlyphForCodePoint(ch.codePointAt(0)!));
}

/** The preferred font, Devanagari when the text needs it, or null when neither can write the text. */
function pick(fonts: Fonts, preferred: FontName, text: string): FontName | null {
  return covers(fonts[preferred], text) ? preferred : covers(fonts.devanagari, text) ? "devanagari" : null;
}

const clean = (s: string | null | undefined) => (s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();

function printed(cert: VerifiedCertificate) {
  return { name: clean(cert.recipient_name), title: clean(cert.course_title), instructor: clean(cert.instructor_name) };
}

/**
 * False when a name or title uses a script the bundled fonts don't have (Tamil or Arabic, say). The page then offers
 * the browser's print window instead, which can use the fonts on the learner's own device.
 */
export async function canDrawCertificatePdf(cert: VerifiedCertificate): Promise<boolean> {
  const fonts = await loadFonts();
  const { name, title, instructor } = printed(cert);
  return pick(fonts, "serif", name) !== null && pick(fonts, "semibold", title) !== null && pick(fonts, "sans", instructor) !== null;
}

export type CertificatePdfInput = { cert: VerifiedCertificate; verifyUrl: string; verifyDisplay: string; legalName: string };
type Run = { text: string; font: FontName; color: string };

export async function renderCertificatePdf({ cert, verifyUrl, verifyDisplay, legalName }: CertificatePdfInput): Promise<Uint8Array<ArrayBuffer>> {
  const fonts = await loadFonts();
  const { name, title, instructor } = printed(cert);
  const nameFont = pick(fonts, "serif", name);
  const titleFont = pick(fonts, "semibold", title);
  const instructorFont = pick(fonts, "sans", instructor);
  if (!nameFont || !titleFont || !instructorFont) throw new Error("certificate text needs a font that isn't bundled");

  const issued = new Date(cert.issued_at);
  const doc = new PDFDocument({
    size: [A4.width, A4.height],
    margin: 0,
    lang: "en-IN",
    // Without a default font pdfkit would load Helvetica from disk.
    font: fonts.sans as unknown as string,
    info: { Title: `${title} · ${name}`, Author: "Ship AI Academy", Subject: `Certificate of completion ${cert.code}`, CreationDate: issued },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<void>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", resolve);
    doc.on("error", reject);
  });
  for (const key of Object.keys(FONT_FILES) as FontName[]) doc.registerFont(key, fonts[key] as unknown as string);

  const width = (text: string, font: FontName, size: number, spacing = 0) =>
    doc.font(font).fontSize(size).widthOfString(text, { characterSpacing: spacing });
  /** One line of text whose CSS line box starts at `top`; returns nothing, the caller moves on by the line height. */
  const put = (text: string, x: number, top: number, lineHeight: number, font: FontName, size: number, color: string, opts: { align?: "left" | "center" | "right"; spacing?: number } = {}) => {
    const { align = "left", spacing = 0 } = opts;
    const { ascent, descent, unitsPerEm } = fonts[font];
    const baseline = top + (lineHeight - ((ascent - descent) / unitsPerEm) * size) / 2 + (ascent / unitsPerEm) * size;
    const w = align === "left" ? 0 : width(text, font, size, spacing);
    doc.font(font).fontSize(size).fillColor(color);
    doc.text(text, x - (align === "center" ? w / 2 : align === "right" ? w : 0), baseline, { lineBreak: false, baseline: "alphabetic", characterSpacing: spacing });
  };
  const line = (x: number, y: number, w: number, color: string) => doc.rect(x, y, w, 1).fill(color);
  // The Prompt Sail mark (docs/brand.md): ">_" drawn as a sailboat, on a 64-unit grid scaled to `size`.
  // `sail` colours the prompt alone (saffron gold on the brand tile).
  const mark = (x: number, y: number, size: number, color: string, opacity = 1, sail = color) => {
    doc.save().translate(x, y).scale(size / 64).lineCap("round").lineJoin("round");
    doc.lineWidth(7.5).strokeColor(sail, opacity).path("M19 10 L41 25.5 L19 41").stroke();
    doc.lineWidth(2).strokeColor(color, opacity).fillColor(color, opacity).path("M9 47 H55 L49.5 55 H14.5 Z").fillAndStroke();
    doc.restore();
  };

  // Paper, borders, watermark. The paper covers the page before scaling, so no white edge is left.
  doc.rect(0, 0, A4.width, A4.height).fill(PAPER);
  doc.scale(SCALE);
  const sheetH = A4.height / SCALE;
  doc.lineWidth(2).rect(27, 27, SHEET_W - 54, sheetH - 54).stroke(ACCENT);
  doc.lineWidth(1).rect(34.5, 34.5, SHEET_W - 69, sheetH - 69).stroke(RULE);
  mark(381, 210, 360, ACCENT, 0.045);

  // Header: logo, name, certificate ID.
  doc.roundedRect(LEFT, 64, 34, 34, 9).fill(ACCENT);
  mark(LEFT + 4, 68, 26, "#ffffff", 1, SAFFRON);
  put("Ship AI Academy", LEFT + 44, 64, 34, "semibold", 19, INK);
  put(cert.code, RIGHT, 64, 34, "mono", 12, INK, { align: "right", spacing: 0.24 });
  put("CERTIFICATE ID", RIGHT - width(cert.code, "mono", 12, 0.24) - 10, 64, 34, "sans", 12, MUTED, { align: "right", spacing: 0.96 });

  // Middle: who and what. `y` walks down the page the way the CSS boxes stack.
  let y = 132;
  put("CERTIFICATE OF COMPLETION", CENTER, y, 21, "semibold", 14, ACCENT, { align: "center", spacing: 4.76 });
  y += 21 + 22;
  put("This certifies that", CENTER, y, 24, "sans", 16, MUTED, { align: "center" });
  y += 24 + 6;
  // Devanagari letters stand much taller than the italic serif at the same size, so they get a smaller size and more room.
  const nameLead = nameFont === "devanagari" ? 1.6 : 1.08;
  const wantName = nameSize(name) * (SHEET_W / 100) * (nameFont === "devanagari" ? 0.72 : 1);
  const nameLines = fitLines(name, wantName, 900, (t, s) => width(t, nameFont, s));
  for (const l of nameLines.lines) {
    put(l, CENTER, y, nameLines.size * nameLead, nameFont, nameLines.size, INK, { align: "center" });
    y += nameLines.size * nameLead;
  }
  y += 12;
  line(CENTER - 133.5, y + 3, 120, RULE);
  line(CENTER + 13.5, y + 3, 120, RULE);
  doc.save().rotate(45, { origin: [CENTER, y + 3.5] }).rect(CENTER - 3.5, y, 7, 7).fill(ACCENT).restore();
  y += 7 + 16;
  put("has successfully completed the course", CENTER, y, 24, "sans", 16, MUTED, { align: "center" });
  y += 24 + 8;
  const titleLines = fitLines(title, courseTitleSize(title) * (SHEET_W / 100), 820, (t, s) => width(t, titleFont, s, -0.015 * s));
  for (const l of titleLines.lines) {
    put(l, CENTER, y, titleLines.size * 1.2, titleFont, titleLines.size, INK, { align: "center", spacing: -0.015 * titleLines.size });
    y += titleLines.size * 1.2;
  }
  y += 12;
  const runs: Run[] = [
    { text: "with a final score of ", font: "sans", color: MUTED },
    { text: `${cert.score_pct}%`, font: "semibold", color: INK },
    ...(instructor ? [{ text: " · Instructor: ", font: "sans", color: MUTED } as Run, { text: instructor, font: instructorFont, color: MUTED }] : []),
  ];
  let x = CENTER - runs.reduce((sum, r) => sum + width(r.text, r.font, 15), 0) / 2;
  for (const r of runs) {
    put(r.text, x, y, 22.5, r.font, 15, r.color);
    x += width(r.text, r.font, 15);
  }

  // Date, seal, signature line.
  put(formatDate(issued, "long"), LEFT, 573, 25.5, "medium", 17, INK);
  line(LEFT, 605, 220, INK);
  put("DATE OF ISSUE", LEFT, 612, 18, "sans", 12, MUTED, { spacing: 0.96 });
  put("For Ship AI Academy", RIGHT, 573, 25.5, "medium", 17, INK, { align: "right" });
  line(RIGHT - 220, 605, 220, INK);
  put("AUTHORISED SIGNATORY", RIGHT, 612, 18, "sans", 12, MUTED, { align: "right", spacing: 0.96 });
  seal(CENTER, 568);

  // Footer: QR code, verify address, issuer.
  line(LEFT, 652, RIGHT - LEFT, "#ddd8ca");
  const qr = encodeQr(verifyUrl);
  const cell = 62 / (qr.length + 2);
  doc.rect(LEFT, 669, 62, 62).fill("#ffffff");
  doc.save().translate(LEFT + cell, 669 + cell).scale(cell).path(qrSvgPath(qr)).fill(INK).restore();
  put("Scan to verify, or visit", LEFT + 76, 679, 19.5, "semibold", 13, INK);
  put(verifyDisplay, LEFT + 76, 701.5, 19, "mono", 12.5, "#3a3950");
  doc.link(LEFT, 669, 76 + width(verifyDisplay, "mono", 12.5), 62, verifyUrl);
  const issuer = ["Issued by Ship AI Academy", ...(legalName && legalName !== "AI Academy" && legalName !== "Ship AI Academy" && covers(fonts.sans, legalName) ? [legalName] : [])];
  issuer.forEach((text, i) => put(text, RIGHT, 700 - issuer.length * 9 + i * 18, 18, "sans", 12.5, MUTED, { align: "right" }));

  function seal(cx: number, cy: number) {
    const k = 124 / 140;
    doc.save().translate(cx - 70 * k, cy - 70 * k + 0).scale(k);
    doc.lineWidth(2).circle(70, 70, 66).stroke(ACCENT);
    doc.lineWidth(1).circle(70, 70, 61).dash(2, { space: 3 }).stroke(ACCENT).undash();
    doc.circle(70, 70, 40).fill(ACCENT);
    // Letters run clockwise from the left on a circle of radius 50, spaced to close the ring evenly.
    const text = "SHIP AI ACADEMY · VERIFIED CERTIFICATE · ";
    const widths = [...text].map((ch) => width(ch, "semibold", 10.5));
    const gap = (2 * Math.PI * 50 - widths.reduce((a, b) => a + b, 0)) / widths.length;
    let along = 0;
    [...text].forEach((ch, i) => {
      const angle = ((along + widths[i] / 2) / 50) * (180 / Math.PI) - 90;
      along += widths[i] + gap;
      if (ch === " ") return;
      doc.save().rotate(angle, { origin: [70, 70] });
      doc.font("semibold").fontSize(10.5).fillColor(ACCENT).text(ch, 70 - widths[i] / 2, 20, { lineBreak: false, baseline: "alphabetic" });
      doc.restore();
    });
    mark(52, 52, 36, "#ffffff", 1, SAFFRON);
    doc.restore();
  }

  doc.end();
  await done;
  return new Uint8Array(Buffer.concat(chunks));
}

/** One line when it fits, else the two most even lines, shrinking only if a line is still too wide. */
export function fitLines(text: string, size: number, maxWidth: number, measure: (text: string, size: number) => number): { lines: string[]; size: number } {
  if (measure(text, size) <= maxWidth) return { lines: [text], size };
  const words = text.split(" ");
  let lines = [text];
  let widest = measure(text, size);
  for (let i = 1; i < words.length; i++) {
    const split = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const w = Math.max(...split.map((l) => measure(l, size)));
    if (w < widest) {
      widest = w;
      lines = split;
    }
  }
  return { lines, size: widest > maxWidth ? (size * maxWidth) / widest : size };
}
