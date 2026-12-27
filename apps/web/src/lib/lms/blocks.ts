/**
 * Interactive blocks in lesson Markdown. A lesson writes a fenced code block whose language names the block:
 * `scenario`, `scene`, `practice`, `calc`, `checklist` or `playground`. Syntax and examples: docs/interactive-lessons.md.
 * A block that doesn't parse returns null and is shown as plain text, so a typo never hides content.
 */
import { findLanguage, language, type LanguageId } from "@/lib/code/languages";
import { formatNumber } from "@/lib/locale";

export const BLOCK_KINDS = ["scenario", "scene", "practice", "calc", "checklist", "playground"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export type Rating = "best" | "ok" | "poor";
export type ScenarioBlock = { kind: "scenario"; title: string; body: string; question: string; options: { rating: Rating; text: string; feedback: string }[] };
/** A short video that stops at `ask` seconds for a choice; a strong reply starts at `reply` seconds. */
export type SceneBlock = Omit<ScenarioBlock, "kind"> & { kind: "scene"; src: string; ask: number; reply: number };
export type PracticeBlock = { kind: "practice"; title: string; body: string; answer: string };
export type ChecklistBlock = { kind: "checklist"; title: string; items: string[] };
export type CalcInput = { name: string; label: string; min: number; max: number; step: number; value: number };
export type CalcUnit = "inr" | "usd" | "number" | "pct" | "hours";
export type CalcOutput = { name: string; expr: string; label: string; unit: CalcUnit };
export type CalcBlock = { kind: "calc"; title: string; body: string; inputs: CalcInput[]; outputs: CalcOutput[] };
/** Code the learner edits and runs in their own browser; `expect` is the output a correct answer prints. */
export type PlaygroundBlock = { kind: "playground"; title: string; language: LanguageId; body: string; code: string; expect: string | null };
export type LessonBlock = ScenarioBlock | SceneBlock | PracticeBlock | ChecklistBlock | CalcBlock | PlaygroundBlock;

const UNITS: readonly string[] = ["inr", "usd", "number", "pct", "hours"];

export function isBlockKind(v: string): v is BlockKind {
  return (BLOCK_KINDS as readonly string[]).includes(v);
}

export function parseBlock(kind: BlockKind, source: string): LessonBlock | null {
  const lines = source.replace(/\r\n/g, "\n").trim().split("\n");
  const title = /^title:\s*(.+)$/.exec(lines[0] ?? "")?.[1].trim();
  if (!title) return null;
  const rest = lines.slice(1);
  if (kind === "scenario") return parseScenario(title, rest);
  if (kind === "scene") return parseScene(title, rest);
  if (kind === "practice") return parsePractice(title, rest);
  if (kind === "calc") return parseCalc(title, rest);
  if (kind === "playground") return parsePlayground(title, rest);
  const items = rest.filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim()).filter(Boolean);
  return items.length ? { kind, title, items } : null;
}

function parseScenario(title: string, lines: string[]): ScenarioBlock | null {
  const at = lines.findIndex((l) => l.startsWith("? "));
  if (at < 0) return null;
  const options: ScenarioBlock["options"] = [];
  for (const line of lines.slice(at + 1)) {
    if (!line.trim()) continue;
    const option = /^- \[(best|ok|poor)\] (.+)$/.exec(line);
    if (option) {
      options.push({ rating: option[1] as Rating, text: option[2].trim(), feedback: "" });
      continue;
    }
    const feedback = /^\s+> ?(.*)$/.exec(line);
    const last = options.at(-1);
    if (!feedback || !last) return null;
    last.feedback = last.feedback ? `${last.feedback}\n${feedback[1]}` : feedback[1];
  }
  if (options.length < 2 || !options.some((o) => o.rating === "best") || options.some((o) => !o.feedback)) return null;
  return { kind: "scenario", title, body: lines.slice(0, at).join("\n").trim(), question: lines[at].slice(2).trim(), options };
}

function parseScene(title: string, lines: string[]): SceneBlock | null {
  const head = new Map<string, string>();
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^(src|ask|reply):\s*(\S+)$/.exec(lines[i]);
    if (!m) break;
    head.set(m[1], m[2]);
  }
  const src = head.get("src") ?? "";
  const ask = Number(head.get("ask"));
  const reply = Number(head.get("reply"));
  // Only our own files in public/scenes, so lesson text can't load a video from another site.
  if (!/^\/scenes\/[a-z0-9-]+\.mp4$/.test(src) || !(ask > 0) || !(reply > ask) || !Number.isFinite(reply)) return null;
  const scenario = parseScenario(title, lines.slice(i));
  return scenario && { ...scenario, kind: "scene", src, ask, reply };
}

function parsePractice(title: string, lines: string[]): PracticeBlock | null {
  const at = lines.indexOf("---");
  if (at < 0) return null;
  const body = lines.slice(0, at).join("\n").trim();
  const answer = lines.slice(at + 1).join("\n").trim();
  return body && answer ? { kind: "practice", title, body, answer } : null;
}

/**
 * An optional `language: js` line (Python when left out), task text, then `---`, then the starter code, then
 * optionally `---` and the expected output. An unknown language makes the block plain text, like any typo.
 */
function parsePlayground(title: string, all: string[]): PlaygroundBlock | null {
  const named = /^language:\s*(\S+)\s*$/.exec(all[0] ?? "");
  const lang = named ? findLanguage(named[1]) : language("python");
  if (!lang) return null;
  const lines = named ? all.slice(1) : all;
  const at = lines.indexOf("---");
  if (at < 0) return null;
  const after = lines.slice(at + 1);
  const second = after.indexOf("---");
  const codeLines = second < 0 ? after : after.slice(0, second);
  // Keep the code's own indentation: drop only blank lines at either end.
  const code = codeLines.join("\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
  const expect = second < 0 ? null : after.slice(second + 1).join("\n").trim() || null;
  if (code.length > 20_000) return null;
  return { kind: "playground", title, language: lang.id, body: lines.slice(0, at).join("\n").trim(), code: code ? `${code}\n` : "", expect };
}

/**
 * Whether a run printed the expected output. Ignores spaces at line ends and blank lines at the end, so a stray
 * trailing space or newline doesn't fail a correct answer.
 */
export function sameOutput(expected: string, actual: string): boolean {
  const norm = (t: string) => t.replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n").trim();
  return norm(expected) === norm(actual);
}

function parseCalc(title: string, lines: string[]): CalcBlock | null {
  const body: string[] = [];
  const inputs: CalcInput[] = [];
  const outputs: CalcOutput[] = [];
  for (const line of lines) {
    if (line.startsWith("input:")) {
      const [name, label, ...nums] = line.slice(6).split("|").map((s) => s.trim());
      const [min, max, step, value] = nums.map(Number);
      if (!/^[a-z_]\w*$/i.test(name) || !label || nums.length !== 4 || ![min, max, step, value].every(Number.isFinite)) return null;
      if (min >= max || step <= 0 || value < min || value > max) return null;
      inputs.push({ name, label, min, max, step, value });
    } else if (line.startsWith("output:")) {
      const [def, label, unit] = line.slice(7).split("|").map((s) => s.trim());
      const m = /^([a-z_]\w*)\s*=\s*(.+)$/i.exec(def);
      if (!m || !label || !UNITS.includes(unit)) return null;
      outputs.push({ name: m[1], expr: m[2], label, unit: unit as CalcUnit });
    } else body.push(line);
  }
  if (!inputs.length || !outputs.length) return null;
  const block: CalcBlock = { kind: "calc", title, body: body.join("\n").trim(), inputs, outputs };
  try {
    runCalc(block, Object.fromEntries(inputs.map((i) => [i.name, i.value])));
  } catch {
    return null;
  }
  return block;
}

/** Outputs are worked out in order, so a later one can use an earlier one by name. */
export function runCalc(block: CalcBlock, values: Record<string, number>): number[] {
  const scope = new Map(Object.entries(values));
  return block.outputs.map((o) => {
    const v = evaluate(o.expr, scope);
    scope.set(o.name, v);
    return v;
  });
}

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  min: Math.min, max: Math.max, ceil: Math.ceil, floor: Math.floor, round: Math.round,
};

/** Arithmetic only: numbers, names, + - * / ( ) and the functions above. Never `eval`. */
export function evaluate(expr: string, scope: ReadonlyMap<string, number>): number {
  const tokens = expr.match(/\d+(?:\.\d+)?|[a-z_]\w*|\S/gi) ?? [];
  let i = 0;
  const fail = (): never => { throw new Error(`Bad expression: ${expr}`); };
  const take = (t: string) => { if (tokens[i++] !== t) fail(); };

  const sum = (): number => {
    let v = product();
    while (tokens[i] === "+" || tokens[i] === "-") v = tokens[i++] === "+" ? v + product() : v - product();
    return v;
  };
  const product = (): number => {
    let v = unary();
    while (tokens[i] === "*" || tokens[i] === "/") v = tokens[i++] === "*" ? v * unary() : v / unary();
    return v;
  };
  const unary = (): number => {
    if (tokens[i] === "-") { i++; return -unary(); }
    return atom();
  };
  const atom = (): number => {
    const t = tokens[i++];
    if (t === undefined) return fail();
    if (t === "(") { const v = sum(); take(")"); return v; }
    if (/^\d/.test(t)) return Number(t);
    if (tokens[i] === "(" && Object.hasOwn(FUNCTIONS, t)) {
      i++;
      const args = [sum()];
      while (tokens[i] === ",") { i++; args.push(sum()); }
      take(")");
      return FUNCTIONS[t](...args);
    }
    return scope.get(t) ?? fail();
  };

  const value = sum();
  if (i !== tokens.length) fail();
  return value;
}

export function formatCalc(v: number, unit: CalcUnit): string {
  if (!Number.isFinite(v)) return "–";
  const digits = Math.abs(v) >= 100 ? 0 : 2;
  const n = (d: number) => formatNumber(v, d);
  if (unit === "inr") return `₹${n(digits)}`;
  if (unit === "usd") return `$${n(digits)}`;
  if (unit === "pct") return `${n(1)}%`;
  if (unit === "hours") return `${n(1)} h`;
  return n(digits);
}
