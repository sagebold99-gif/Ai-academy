import { VIDEO } from "@academy/shared/video";

export type Word = { start: number; end: number; word: string };

/** Groups spoken words into short caption lines: at most 3 words and 20 characters, broken at sentence ends. */
export function groupWords(words: readonly Word[], maxWords = 3, maxChars = 20): Word[][] {
  const groups: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    const text = cur.map((x) => x.word).concat(w.word).join(" ");
    if (cur.length && (cur.length >= maxWords || text.length > maxChars)) {
      groups.push(cur);
      cur = [];
    }
    cur.push(w);
    if (/[.!?]$/.test(w.word)) {
      groups.push(cur);
      cur = [];
    }
  }
  if (cur.length) groups.push(cur);
  return groups;
}

/** ASS time: h:mm:ss.cc */
export function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

/** ASS text must not open override blocks or contain line breaks. */
const assText = (s: string) => s.replace(/[{}\\]/g, "").replace(/\s+/g, " ").trim();

/**
 * Word-by-word captions as an ASS file for FFmpeg's subtitles filter. Each line stays on screen
 * while its words are spoken; the word being said is highlighted. The lines sit in the middle of
 * the lower half, clear of the bottom area where Instagram and YouTube show their own text.
 */
export function buildAss(words: readonly Word[], opts: { highlight?: string; font?: string } = {}): string {
  // ASS colours are &HBBGGRR.
  const hex = (opts.highlight ?? "#FACC15").replace("#", "");
  const hl = `&H${hex.slice(4, 6)}${hex.slice(2, 4)}${hex.slice(0, 2)}&`;
  const font = opts.font ?? "DejaVu Sans";
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${VIDEO.width}`,
    `PlayResY: ${VIDEO.height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // Alignment 5 = centre; positioned with \pos below.
    `Style: Word,${font},78,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,-1,0,0,0,100,100,0,0,1,6,2,5,90,170,0,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const lines: string[] = [];
  const x = Math.round((90 + (VIDEO.width - 170)) / 2);
  const y = 1360;
  const groups = groupWords(words);
  groups.forEach((g, gi) => {
    const groupEnd = Math.max(g[g.length - 1]!.end, (groups[gi + 1]?.[0]?.start ?? g[g.length - 1]!.end) - 0.02);
    g.forEach((w, wi) => {
      const start = wi === 0 ? g[0]!.start : w.start;
      const end = wi === g.length - 1 ? groupEnd : g[wi + 1]!.start;
      if (end <= start) return;
      const text = g
        .map((x2, i) => (i === wi ? `{\\c${hl}}${assText(x2.word)}{\\c&HFFFFFF&}` : assText(x2.word)))
        .join(" ");
      lines.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Word,,0,0,0,,{\\pos(${x},${y})}${text}`);
    });
  });
  return `${header.join("\n")}\n${lines.join("\n")}\n`;
}
