import { tokens } from "./help-search.js";

// A lesson's Markdown as text a model can explain from: Ada's chat on the lesson page and the Help desk both use it.
// Pure: tests/lesson-text.test.ts.

/** Interactive blocks (docs/interactive-lessons.md). Their settings aren't prose, and some hold the answers. */
const WIDGETS = new Set(["scenario", "scene", "practice", "calc", "checklist", "playground"]);

/** The lesson without its interactive blocks. Ordinary code blocks stay. */
export function cleanLessonText(md: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  let skip = false;
  for (const line of md.replace(/\r/g, "").split("\n")) {
    const m = /^(`{3,})\s*([a-z]*)/i.exec(line);
    if (fence === null && m) {
      fence = m[1]!;
      skip = WIDGETS.has(m[2]!.toLowerCase());
      if (!skip) out.push(line);
    } else if (fence !== null && line.trim() === fence) {
      if (!skip) out.push(line);
      fence = null;
      skip = false;
    } else if (!skip) {
      out.push(line);
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * The lesson cut to `max` characters: the opening, then the sections that share the most words with the question, in
 * the lesson's own order. A question with no words of the lesson ("explain this page") gets the lesson from the top.
 */
export function fitLessonText(md: string, question: string, max = 7000): string {
  const text = cleanLessonText(md);
  if (text.length <= max) return text;
  const sections = text.split(/\n(?=#{2,4} )/);
  const q = new Set(tokens(question));
  const score = (s: string) => new Set(tokens(s).filter((w) => q.has(w))).size;
  const order = sections.map((s, i) => ({ i, s, n: i === 0 ? Infinity : score(s) })).sort((a, b) => b.n - a.n || a.i - b.i);
  const keep = new Map<number, string>();
  let left = max;
  for (const { i, s } of order) {
    if (left < 200) break;
    const part = s.slice(0, left);
    keep.set(i, part);
    left -= part.length + 2;
  }
  return [...keep.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s).join("\n\n");
}
