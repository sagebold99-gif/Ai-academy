import { searchHelp } from "@academy/shared/help-search";
import { fitLessonText } from "@academy/shared/lesson-text";
import type { Category } from "./contracts.js";
import { memoryNotes, type MemoryItem } from "./runtime.js";

/**
 * The specialists' tools for one help request (docs/automation/desk-tools.md). The database looks everything up once,
 * read only and for the asker alone (ops.desk_facts); fixed rules here pick what the request needs, so the same words
 * always use the same tools, the model never picks one, and the rest never reaches a model.
 */

export type DeskResource = { kind: "read" | "watch" | "try"; title: string; url: string; source: string; why: string };
export type DeskLesson = {
  id: string; title: string; kind: string; module: string | null; course: string; path: string; text: string; resources: DeskResource[];
};
export type Desk = {
  /** Why this must reach the superadmin, or null when it is routine (ops.help_critical, the one list). */
  critical: string | null;
  /** True while the superadmin lets routine replies go out by themselves. */
  auto: boolean;
  style: DeskResource["kind"] | null;
  lesson: DeskLesson | null;
  learning: Record<string, unknown>[];
  certificates: Record<string, unknown>[];
  orders: Record<string, unknown>[];
  catalogue: Record<string, unknown>[];
  /** Site checks that fail right now. */
  site: string[];
};

const SITE_LABEL: Record<string, string> = {
  email: "Emails from the site are going out late right now.",
  "private-model": "The AI answers on the site are not working right now.",
  tutor: "Answers from the lesson tutor are delayed right now.",
};

type LookupKey = "learning" | "certificates" | "orders" | "catalogue" | "site";
const LOOKUPS: { key: LookupKey; who: string; categories: Category[]; re: RegExp }[] = [
  { key: "learning", who: "Kiran looked up their courses and progress", categories: ["course", "account"], re: /\b(courses?|lessons?|progress|enrol\w*|complet\w*|finish\w*|next|continue|access|certificates?|exams?|quiz\w*)\b/i },
  { key: "certificates", who: "Kiran looked up their certificates", categories: [], re: /\bcertificat\w*\b/i },
  { key: "orders", who: "Lekha looked up their orders", categories: ["billing"], re: /\b(orders?|paid|pay|payments?|invoices?|refund\w*|charged|deducted|money|bought|purchas\w*|receipt)\b/i },
  { key: "catalogue", who: "Neha looked up the course list", categories: [], re: /\b(which|next|recommend\w*|suggest\w*|start with|courses?|price|cost|fees?|learn)\b/i },
  { key: "site", who: "Ojas checked the site", categories: ["technical"], re: /\b(error|bug|broken|load\w*|play\w*|open\w*|e-?mails?|not working|crash\w*|blank|slow|stuck)\b/i },
];

/** One thing the reply may be built from. `key` is what the model names in used_notes. */
export type Source = { key: string; who: string; data: unknown };

export type Gathered = { sources: Source[]; lesson: DeskLesson | null };

/** What this request may be answered from. `everything`: the second look, when the first didn't cover it. */
export function gather(t: { subject: string; body: string; category: Category; site_test?: string[] | undefined }, desk: Desk, memory: MemoryItem[], everything = false): Gathered {
  const text = `${t.subject}\n${t.body.replace(/\(Sent from the AI assistant on [^)]*\)/g, "")}`;
  const sources: Source[] = [];
  const { lesson } = desk;
  if (lesson && lesson.text.trim()) {
    sources.push({
      key: "lesson", who: "Ada read the lesson",
      data: { title: lesson.title, course: lesson.course, page: lesson.path, text: fitLessonText(lesson.text, text, 7000) },
    });
  }
  if (t.site_test?.length) sources.push({ key: "site_test", who: "Ojas tested the lesson", data: t.site_test });
  for (const l of LOOKUPS) {
    const rows = l.key === "site" ? desk.site.map((k) => SITE_LABEL[k]).filter(Boolean) : desk[l.key];
    // Orders only ever go along when the request is about money.
    const wanted = l.categories.includes(t.category) || l.re.test(text) || (everything && l.key !== "orders");
    if (wanted && rows.length) sources.push({ key: l.key, who: l.who, data: rows });
    else if (wanted && l.key !== "catalogue") sources.push({ key: l.key, who: l.who, data: l.key === "site" ? "No known problem." : "Nothing on record." });
  }
  for (const a of searchHelp(text, "learner", everything ? 6 : 3)) {
    sources.push({ key: `page:${a.id}`, who: "Help page", data: { title: a.title, page: a.href, text: a.body } });
  }
  for (const n of memoryNotes(memory).slice(0, 20)) {
    // Notes saved from a made-up question teach nothing.
    if (!/^(help|faq)\.test-/.test(n.key)) sources.push({ key: n.key, who: "Help note", data: n.text });
  }
  return { sources, lesson };
}

/** The sources a finished draft names, for the Quality gate: the same facts the Help desk had. */
export function sourcesNamed(all: Source[], keys: string[]): Source[] {
  const wanted = new Set(keys);
  return all.filter((s) => wanted.has(s.key));
}

/** Up to two approved resources of the lesson, the kind the learner likes first. */
export function lessonLinks(desk: Desk): DeskResource[] {
  const all = desk.lesson?.resources ?? [];
  return [...all].sort((a, b) => Number(b.kind === desk.style) - Number(a.kind === desk.style)).slice(0, 2);
}

const SIGN_OFF = "The AI Academy team";
const ASK_ADA = "Still not clear? Open the lesson and ask Ada in the chat. She can explain it another way.";
/** The most a whole reply may hold (contracts.ts). The model's own part is shorter, so the sign-off always fits. */
const MAX_REPLY = 2000;

/** Replies go out as plain text, so marks like **this** or *this* would show as they are. */
export const withoutMarks = (s: string): string =>
  s.replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/(?<![\w*])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?![\w*])/g, "$1");

/** The model's words plus what code adds: the links (never written by the model) and the sign-off. */
export function finishReply(reply: string, desk: Desk, used: string[]): string {
  const parts = [withoutMarks(reply.trim())];
  const add = (p: string) => {
    if ([...parts, p, SIGN_OFF].join("\n\n").length <= MAX_REPLY) parts.push(p);
  };
  if (used.includes("lesson")) {
    const links = lessonLinks(desk);
    if (links.length) add(["More on this:", ...links.map((l) => `- ${l.title} (${l.source}): ${l.url}`)].join("\n"));
    add(ASK_ADA);
  }
  parts.push(SIGN_OFF);
  return parts.join("\n\n");
}

const line = (v: unknown): string =>
  typeof v === "string" ? v
    : Object.entries(v as Record<string, unknown>).filter(([k, x]) => x !== null && x !== undefined && k !== "page")
      .map(([k, x]) => `${k.replaceAll("_", " ")}: ${x === true ? "yes" : x === false ? "no" : String(x)}`).join(" · ");

/** What the specialists found, in words for the superadmin's card. */
export function factSections(sources: Source[]): { label: string; text: string }[] {
  return sources
    .filter((s) => s.key === "site_test" || (LOOKUPS.some((l) => l.key === s.key) && s.key !== "catalogue"))
    .map((s) => ({ label: s.who, text: (Array.isArray(s.data) ? s.data.map(line).join("\n") : line(s.data)).slice(0, 2000) }));
}
