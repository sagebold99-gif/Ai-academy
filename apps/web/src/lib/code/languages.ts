/**
 * The languages the coding playground runs, all in the learner's browser (docs/coding-playground.md).
 * Kept free of browser code so lesson parsing (lib/lms/blocks.ts) can use it on the server.
 */
export const LANGUAGES = [
  { id: "python", label: "Python", monaco: "python", ext: "py", aliases: ["python", "py"] },
  { id: "javascript", label: "JavaScript", monaco: "javascript", ext: "js", aliases: ["javascript", "js"] },
  { id: "typescript", label: "TypeScript", monaco: "typescript", ext: "ts", aliases: ["typescript", "ts"] },
  { id: "sql", label: "SQL", monaco: "sql", ext: "sql", aliases: ["sql", "sqlite"] },
  // Real PostgreSQL with pgvector. A .sql file still opens as "sql", the first language with that ending.
  { id: "postgres", label: "PostgreSQL", monaco: "pgsql", ext: "sql", aliases: ["postgres", "postgresql", "pg"] },
] as const;

export type LanguageId = (typeof LANGUAGES)[number]["id"];
export type Language = (typeof LANGUAGES)[number];

/** A language by id or alias ("js", "ts", "py"), case-insensitive; null if unknown. */
export function findLanguage(name: string): Language | null {
  const n = name.trim().toLowerCase();
  return LANGUAGES.find((l) => (l.aliases as readonly string[]).includes(n)) ?? null;
}

export function language(id: LanguageId): Language {
  return LANGUAGES.find((l) => l.id === id)!;
}
