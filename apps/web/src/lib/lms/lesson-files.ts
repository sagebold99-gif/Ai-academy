import { safeFileName } from "./live-materials";

/**
 * Files an instructor adds to a lesson's resources. They sit in the private "lesson-files" bucket at
 * <lesson>/<file> (supabase migration 20270111000000), and the resource's link is a page of this site that checks who
 * is asking. Pure helpers, shared by the editor, the lesson page and the route (tests/lesson-files.test.ts).
 */
export const LESSON_FILES_BUCKET = "lesson-files";
export const MAX_RESOURCES = 20;
/** An uploaded file no resource points at is deleted after this long, so an unsaved lesson keeps it for a day. */
export const UNUSED_FILE_MS = 24 * 60 * 60 * 1000;

export type LessonResource = { label: string; url: string };

const FILE_URL = /^\/api\/lesson-files\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/([a-z0-9][a-z0-9._-]{0,119})$/;

export function lessonFileName(fileName: string, random: string): string {
  return `${random.slice(0, 12)}-${safeFileName(fileName)}`;
}
export function lessonFileUrl(lessonId: string, name: string): string {
  return `/api/lesson-files/${lessonId}/${name}`;
}
/** The lesson and stored name behind a lesson file's link, or null for any other link. */
export function parseLessonFileUrl(url: string): { lessonId: string; name: string } | null {
  const m = FILE_URL.exec(url);
  return m && !m[2]!.includes("..") ? { lessonId: m[1]!, name: m[2]! } : null;
}
/** The name a person downloads: the stored one without its random start. */
export function downloadName(name: string): string {
  return name.replace(/^[a-z0-9]{12}-/, "");
}

/** What a lesson page may link to: a https address or a file of this site's lessons. Anything else is left out. */
export function lessonResources(raw: unknown): LessonResource[] {
  return (Array.isArray(raw) ? raw : []).filter(
    (r): r is LessonResource =>
      !!r && typeof r === "object" && typeof (r as LessonResource).url === "string" && typeof (r as LessonResource).label === "string" &&
      (/^https:\/\//.test((r as LessonResource).url) || !!parseLessonFileUrl((r as LessonResource).url)),
  );
}

/** The editor's rows as the form sends them: "Label | link", one per line. Empty rows are left out. */
export function resourceLines(rows: LessonResource[]): string {
  return rows
    .map((r) => ({ label: r.label.replace(/\s*[|\r\n]+\s*/g, " ").trim(), url: r.url.trim() }))
    .filter((r) => r.label || r.url)
    .map((r) => `${r.label || r.url} | ${r.url}`)
    .join("\n");
}

/** Stored files of a lesson that no resource uses any more. */
export function unusedLessonFiles(stored: { name: string; created_at: string | null }[], resources: LessonResource[], lessonId: string, nowMs: number): string[] {
  const used = new Set(resources.map((r) => parseLessonFileUrl(r.url)).filter((f) => f?.lessonId === lessonId).map((f) => f!.name));
  return stored
    .filter((f) => !used.has(f.name) && f.created_at && nowMs - new Date(f.created_at).getTime() > UNUSED_FILE_MS)
    .map((f) => `${lessonId}/${f.name}`);
}
