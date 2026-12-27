import { fitLessonText } from "@academy/shared/lesson-text";
import type { AdaDb } from "./tools";

// The lesson a person has open while they talk to Ada. Read through their own session, so she sees exactly the
// lessons they may open and nothing else. Tests: tests/ada-lesson.test.ts.

export type AdaLesson = { id: string; title: string; course: string; text: string };

/** The course and lesson of a lesson page's path, or null on any other page. */
export function lessonPath(page: string | null): { course: string; lesson: string } | null {
  const m = /^\/learn\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(page ?? "");
  return m ? { course: m[1], lesson: m[2] } : null;
}

export async function loadLesson(db: AdaDb, page: string | null, question: string): Promise<AdaLesson | null> {
  const at = lessonPath(page);
  if (!at) return null;
  try {
    const { data: course } = await db.from("courses").select("id, title").eq("slug", at.course).maybeSingle();
    if (!course) return null;
    const { data: lesson } = await db.from("lessons").select("id, title").eq("course_id", course.id).eq("slug", at.lesson).maybeSingle();
    if (!lesson) return null;
    const { data: content } = await db.from("lesson_content").select("body_md").eq("lesson_id", lesson.id).maybeSingle();
    const text = fitLessonText(content?.body_md ?? "", question);
    return text ? { id: lesson.id, title: lesson.title, course: course.title, text } : null;
  } catch {
    // Ada still answers from the help articles.
    return null;
  }
}

/*
 * Words that make a message about the site, money or a person even while a lesson is open. The general list
 * (intents.ts, needsPerson) also has "error", "bug" and "human", which on a lesson are usually the subject itself.
 */
const SITE_RE =
  /\b(refund|money back|charged|(double|my|a) payment|i paid|paid twice|deducted|debited|invoice|no access|can'?t (access|open|log ?in|sign ?in)|delete (my )?account|my data|wrong name|change (the )?name on|switch to (the )?cohort|upgrade to (the )?cohort|complain(t)?|(speak|talk) to (a )?(human|person|someone)|real person|help ?desk|(raise|open|create) (a |my )?(support )?ticket)\b|\b(video|page|quiz|player|site|lesson|button|audio)\b[^.?!]{0,25}(\b(not|cant|wont|doesnt|isnt|never|stopped|stuck)\b|n['’]t\b)[^.?!]{0,12}\b(load|play|open|work|show|submit|sav)/i;

export const aboutTheSite = (message: string): boolean => SITE_RE.test(message);

// Their own records, or choosing a course: Ada looks those up as on any other page.
const RECORDS_RE = /\b(my (courses?|learning|progress|orders?|invoices?|payments?|certificates?|help requests?|requests?|exams?)|certificates?|enrol\w*|which course|next course|price|fees?|how much)\b/i;

export const aboutTheirRecords = (message: string): boolean => RECORDS_RE.test(message);

/** After this many questions in one chat, a lesson question may also go to the help desk when Ada asks for it. */
export const TRIES_BEFORE_HELP_DESK = 2;
