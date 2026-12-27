import "server-only";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * Guides: long articles kept as markdown files in apps/web/content/guides/<slug>.md (docs/guides.md).
 * Each file opens with a small front-matter block. The parser below is strict on purpose: a typo in a field
 * name or a date fails the tests and the build instead of quietly publishing a half-described article.
 */
export type Guide = {
  slug: string;
  title: string;
  description: string;
  /** Publishing day, YYYY-MM-DD. */
  date: string;
  /** Day of the last real change, YYYY-MM-DD, or null. */
  updated: string | null;
  /** Slug of the course this guide leads to, or null. */
  course: string | null;
  /** Drafts are never listed, rendered or put in the sitemap. */
  draft: boolean;
  /** The markdown after the front matter. */
  body: string;
};

/** Who writes the guides: the instructor named on the course pages. Guides are first-hand, so there is one author. */
export const GUIDE_AUTHOR = "Rishi Panchal";

/** Lower-case words joined by single hyphens, as in course slugs. Also the rule for a guide's file name. */
export const GUIDE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A parameter value no guide can have (it fails GUIDE_SLUG). The article route uses it while there are no guides. */
export const NO_GUIDES_PARAM = "__none__";

export const TITLE_MAX = 110;
export const DESCRIPTION_MAX = 200;

const FIELDS = ["title", "description", "date", "updated", "course", "draft"] as const;
type Field = (typeof FIELDS)[number];

export class GuideFormatError extends Error {
  constructor(slug: string, problem: string) {
    super(`Guide "${slug}": ${problem}`);
    this.name = "GuideFormatError";
  }
}

/** A real calendar day written YYYY-MM-DD (2027-02-30 is refused). */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/** Drops one pair of matching quotes around a value, so `title: "A: B"` works. */
function unquote(value: string): string {
  const quote = value[0];
  return value.length >= 2 && (quote === '"' || quote === "'") && value.endsWith(quote) ? value.slice(1, -1) : value;
}

/** True when the markdown has a level-one heading outside a code fence. The page already prints the title as its h1. */
function hasTopHeading(body: string): boolean {
  let fence: string | null = null;
  for (const line of body.split("\n")) {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark) {
      if (!fence) fence = mark[0];
      else if (mark[0] === fence) fence = null;
      continue;
    }
    if (!fence && /^#\s+\S/.test(line)) return true;
  }
  return false;
}

/**
 * Reads one guide file. The file must start with a front-matter block:
 *
 *   ---
 *   title: ...
 *   description: ...
 *   date: 2027-01-15
 *   ---
 *
 * One `key: value` per line. Known keys only, each at most once. Throws GuideFormatError with the reason.
 */
export function parseGuide(slug: string, source: string): Guide {
  function fail(problem: string): never {
    throw new GuideFormatError(slug, problem);
  }
  if (!GUIDE_SLUG.test(slug)) fail("the file name must be lower-case words joined by hyphens, like my-first-guide.md");
  const lines = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  if (lines[0].trimEnd() !== "---") fail("the file must start with a front-matter block (a line with only ---)");
  const end = lines.findIndex((line, i) => i > 0 && line.trimEnd() === "---");
  if (end === -1) fail("the front-matter block is not closed (add a line with only --- after the fields)");

  const fields = new Map<Field, string>();
  for (const line of lines.slice(1, end)) {
    if (line.trim() === "") continue;
    const match = /^([a-z]+):(?:\s+(.*))?$/.exec(line.trimEnd());
    if (!match) fail(`can't read the front-matter line "${line}" (write it as key: value)`);
    const [, key, raw = ""] = match;
    if (!(FIELDS as readonly string[]).includes(key)) fail(`unknown field "${key}" (allowed: ${FIELDS.join(", ")})`);
    if (fields.has(key as Field)) fail(`the field "${key}" is there twice`);
    fields.set(key as Field, unquote(raw.trim()).trim());
  }

  const title = fields.get("title") ?? "";
  if (!title) fail("title is missing");
  if (title.length > TITLE_MAX) fail(`title is longer than ${TITLE_MAX} characters`);
  const description = fields.get("description") ?? "";
  if (!description) fail("description is missing");
  if (description.length > DESCRIPTION_MAX) fail(`description is longer than ${DESCRIPTION_MAX} characters`);
  const date = fields.get("date") ?? "";
  if (!date) fail("date is missing");
  if (!isDay(date)) fail(`date "${date}" is not a real day written as YYYY-MM-DD`);

  let updated: string | null = null;
  if (fields.has("updated")) {
    updated = fields.get("updated") ?? "";
    if (!isDay(updated)) fail(`updated "${updated}" is not a real day written as YYYY-MM-DD`);
    if (updated < date) fail("updated is earlier than date");
  }
  let course: string | null = null;
  if (fields.has("course")) {
    course = fields.get("course") ?? "";
    if (!GUIDE_SLUG.test(course)) fail(`course "${course}" is not a course slug`);
  }
  let draft = false;
  if (fields.has("draft")) {
    const value = fields.get("draft");
    if (value !== "true" && value !== "false") fail(`draft must be true or false, not "${value}"`);
    draft = value === "true";
  }

  const body = lines.slice(end + 1).join("\n").trim();
  if (!body) fail("there is no text after the front matter");
  if (hasTopHeading(body)) fail("the text has a level-one heading (# ...); the page already shows the title, so start sections at ##");
  return { slug, title, description, date, updated, course, draft, body };
}

/** Newest first; the same day sorts by slug so the order never flips between builds. */
function byNewest(a: Guide, b: Guide): number {
  return a.date === b.date ? a.slug.localeCompare(b.slug) : a.date < b.date ? 1 : -1;
}

/**
 * Every guide in a folder, drafts included, newest first. README.md is the folder's own manual and is skipped;
 * any other .md file must be a valid guide. A folder that doesn't exist holds no guides.
 */
export function loadGuides(dir: string): Guide[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md") && file.toLowerCase() !== "readme.md")
    .map((file) => parseGuide(file.slice(0, -".md".length), readFileSync(path.join(dir, file), "utf8")))
    .sort(byNewest);
}

/** What visitors and search engines may see: everything that isn't a draft. */
export function publishedGuides(all: Guide[]): Guide[] {
  return all.filter((g) => !g.draft);
}

// process.cwd() is apps/web in dev, on Vercel and in the standalone server; next.config.ts ships the files
// (outputFileTracingIncludes), as it does for the certificate fonts.
export const GUIDES_DIR = path.join(process.cwd(), "content", "guides");

let cached: Guide[] | undefined;

/**
 * The published guides, newest first. The files only change with a deploy, so production reads them once;
 * in development they are read again each time, so an edit shows up on reload.
 */
export function getGuides(): Guide[] {
  if (process.env.NODE_ENV !== "production") return publishedGuides(loadGuides(GUIDES_DIR));
  return (cached ??= publishedGuides(loadGuides(GUIDES_DIR)));
}

/** One published guide, or null (unknown slug, or a draft). */
export function getGuide(slug: string): Guide | null {
  return getGuides().find((g) => g.slug === slug) ?? null;
}
