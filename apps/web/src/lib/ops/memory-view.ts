import { DEPARTMENT_LABEL, DEPARTMENTS } from "@academy/shared/agents";
import type { MemoryNote } from "@/lib/database.types";

// How Admin > Agent memory reads the notes. Pure, so tests can cover every shape a note's value can have.

/** What a note says: words, a course review, or (for a shape this page doesn't know yet) its fields. */
export type NoteContent =
  | { kind: "text"; question: string | null; text: string }
  | { kind: "review"; passed: boolean; findings: string[]; published: boolean | null; courseUpdatedAt: string | null }
  | { kind: "fields"; fields: { label: string; value: string }[] };

const words = (key: string) => {
  const s = key.replace(/[_-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export function noteContent(value: unknown): NoteContent {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { kind: "text", question: null, text: typeof value === "string" ? value : JSON.stringify(value) };
  }
  const v = value as Record<string, unknown>;
  if (typeof v.text === "string") {
    const qa = /^Q:\s*(\S.*?)\s*\n+A:\s*(\S[\s\S]*)$/.exec(v.text.trim());
    return qa ? { kind: "text", question: qa[1]!, text: qa[2]! } : { kind: "text", question: null, text: v.text };
  }
  if (typeof v.passed === "boolean" && Array.isArray(v.findings)) {
    return {
      kind: "review",
      passed: v.passed,
      findings: v.findings.map((f) => (typeof f === "string" ? f : JSON.stringify(f))),
      published: typeof v.published === "boolean" ? v.published : null,
      courseUpdatedAt: typeof v.course_updated_at === "string" && !Number.isNaN(Date.parse(v.course_updated_at)) ? v.course_updated_at : null,
    };
  }
  return {
    kind: "fields",
    fields: Object.entries(v).map(([k, x]) => ({ label: words(k), value: typeof x === "string" ? x : JSON.stringify(x) })),
  };
}

/** The course a note is about, from its scope "course:<id>". */
export const courseId = (scope: string) => (scope.startsWith("course:") ? scope.slice("course:".length) : null);

export type NoteGroup = { id: string; label: string; notes: MemoryNote[] };

/** Notes by who uses them: the whole team, each department in its usual order, single agents, then course reviews. */
export function groupNotes(notes: MemoryNote[], agentName: (key: string) => string): NoteGroup[] {
  const place = (scope: string): { id: string; label: string; order: number } => {
    if (scope === "team") return { id: "team", label: "The whole team", order: 0 };
    if (scope.startsWith("dept:")) {
      const key = scope.slice("dept:".length);
      const i = (DEPARTMENTS as readonly string[]).indexOf(key);
      return { id: `dept-${key}`, label: i < 0 ? words(key) : DEPARTMENT_LABEL[DEPARTMENTS[i]!], order: i < 0 ? 99 : 1 + i };
    }
    if (scope.startsWith("agent:")) {
      const key = scope.slice("agent:".length);
      return { id: `agent-${key}`, label: agentName(key), order: 100 };
    }
    if (scope.startsWith("course:")) return { id: "courses", label: "Course notes", order: 101 };
    return { id: scope.replace(/[^a-z0-9-]+/gi, "-"), label: scope, order: 102 };
  };
  const groups = new Map<string, NoteGroup & { order: number }>();
  for (const n of notes) {
    const p = place(n.scope);
    const g = groups.get(p.id) ?? { ...p, notes: [] };
    g.notes.push(n);
    groups.set(p.id, g);
  }
  return [...groups.values()]
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ id, label, notes: list }) => ({ id, label, notes: list }));
}
