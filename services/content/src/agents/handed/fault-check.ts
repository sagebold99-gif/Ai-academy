import { z } from "zod";
import { safeFetch } from "@academy/shared/safe-fetch";
import { HANDED_OVER } from "@academy/shared/ticket";
import { routedFields, type Category, type RoutedTicket } from "../contracts.js";
import { gather } from "../desk.js";
import type { Handler, HandlerResult } from "../runtime.js";
import { needsAnswer } from "../support.js";

/**
 * Ojas's lesson test (fault.check, docs/automation/hand-overs.md): for a help request about a lesson that doesn't work, open
 * the lesson's page and its video from outside. Fixed rules and fixed words, no model.
 *   both work    -> what to try, sent by the database while the superadmin has handed that over (fault.reply);
 *   one doesn't  -> "Needs your answer", with what was found;
 *   can't tell, or it is about something else -> the Help desk as before, with the result beside it.
 */
const lessonSource = z.object({
  title: z.string(), course: z.string(), path: z.string().regex(/^\/learn\/[a-z0-9-]+\/[a-z0-9-]+$/),
  video_provider: z.string().nullable(), video_ref: z.string().nullable(),
  // The links under the lesson's Watch section (migration 20270115000000); missing before it.
  resources: z.array(z.string()).max(50).default([]),
}).nullable();
type Lesson = NonNullable<z.infer<typeof lessonSource>>;
export type Seen = { what: "page" | "video"; ok: boolean | null; text: string };
type Fetch = typeof safeFetch;

const LESSON_PATH = /\/learn\/[a-z0-9-]+\/[a-z0-9-]+/;
/** A lesson named in words, as Ada writes it: "Intro to LLM Engineering, lesson 3". The database finds which one. */
const LESSON_NAMED = /\blesson\s+\d{1,3}\b/i;
/** The person's own words asking for a person. Ada's closing line ("It needs a person") doesn't count. */
const ASKS_FOR_PERSON = /\b((talk|speak|chat) (to|with) (a |an |the |some )?(real )?(person|human|someone|agent|team member|staff)|real person|human being|call me|phone me|ring me)\b/i;
const ABOUT_LOADING = /\b(video|play(s|ing|er)?|load(s|ing)?|open(s|ing)?|blank|black|white screen|buffer\w*|frozen|freez\w*|page)\b/i;
const FAULT = /\b(not (work|play|load|open)\w*|(does|do|did|is|will|wo|ca)n'?t (work|play|load|open|show|start)\w*|doesn'?t (work|play|load|open|show|start)\w*|can'?t (see|watch|open|play|load)|blank|black|broken|error|404|500|stuck|crash\w*|buffer\w*|freez\w*|frozen|unavailable|bug)\b/i;

/** A request that names a lesson and says that it doesn't work. */
export function lessonFault(t: { subject: string; body: string; category: Category }): boolean {
  const text = `${t.subject}\n${t.body}`;
  return (t.category === "technical" || t.category === "course") && (LESSON_PATH.test(t.body) || LESSON_NAMED.test(text)) && FAULT.test(text);
}

/** Someone who asked for a person, or marked the request urgent, gets a person whatever the test finds. */
export function wantsPerson(t: { subject: string; body: string; urgent?: boolean | undefined }): boolean {
  return t.urgent === true || ASKS_FOR_PERSON.test(`${t.subject}\n${t.body.replace(HANDED_OVER, "")}`);
}

/** The YouTube id in a link, or null. */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    const id = host === "youtu.be" ? u.pathname.slice(1, 12)
      : host === "youtube.com" || host === "youtube-nocookie.com"
        ? u.searchParams.get("v")?.slice(0, 11) ?? u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/)?.[1] ?? ""
        : "";
    return /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const TIMEOUT_MS = 8_000;
async function status(open: Fetch, url: string, headers: Record<string, string>): Promise<number | null> {
  try {
    return (await open(url, { timeoutMs: TIMEOUT_MS, maxBytes: 4_000_000, headers: { "user-agent": "ai-academy-lesson-test/1.0", ...headers } })).status;
  } catch {
    return null;
  }
}

/** YouTube's own word on a video: 200 only while it is public and may play on other sites. */
async function youtube(open: Fetch, id: string, what: string): Promise<Seen> {
  const s = await status(open, `https://www.youtube.com/oembed?${new URLSearchParams({ format: "json", url: `https://www.youtube.com/watch?v=${id}` })}`, {});
  return s === 200 ? { what: "video", ok: true, text: `${what} is on YouTube and may play on our site.` }
    : s === 401 || s === 403 ? { what: "video", ok: false, text: `${what} is private, or YouTube doesn't let it play on our site.` }
      : s === 400 || s === 404 ? { what: "video", ok: false, text: `${what} is no longer on YouTube.` }
        : { what: "video", ok: null, text: "YouTube didn't answer our test." };
}

/** Opens the lesson's page and its video. `ok: null` means it couldn't be tested, which says nothing about the lesson. */
export async function testLesson(lesson: Lesson, site: string | null, open: Fetch = safeFetch): Promise<Seen[]> {
  const seen: Seen[] = [];
  if (site) {
    // Signed out, a lesson sends us to the sign-in page: an answer below 400 means the site serves it.
    const s = await status(open, `${site}${lesson.path}`, { accept: "text/html" });
    seen.push(s === null ? { what: "page", ok: null, text: "The page didn't answer our test." }
      : s < 400 ? { what: "page", ok: true, text: "The page opens." } : { what: "page", ok: false, text: `The page answers with an error (${s}).` });
  }
  if (lesson.video_provider === "youtube" && /^[\w-]{11}$/.test(lesson.video_ref ?? "")) {
    seen.push(await youtube(open, lesson.video_ref!, "Its video"));
  } else if (lesson.video_provider && lesson.video_ref) {
    seen.push({ what: "video", ok: null, text: "Its video isn't on YouTube, so it wasn't tested." });
  } else {
    // No main video: the lesson may show its videos under Watch instead (lesson_content.resources).
    const watch = [...new Set(lesson.resources.map(youtubeId).filter((id): id is string => !!id))].slice(0, 3);
    if (!watch.length) {
      seen.push({ what: "video", ok: null, text: "The lesson has no video." });
    } else {
      const each = await Promise.all(watch.map((id, i) => youtube(open, id, watch.length === 1 ? "Its video under Watch" : `Watch video ${i + 1}`)));
      const bad = each.find((v) => v.ok === false);
      const unsure = each.find((v) => v.ok === null);
      seen.push(bad ?? unsure ?? { what: "video", ok: true, text: watch.length === 1 ? each[0]!.text : "Its videos under Watch are on YouTube and may play on our site." });
    }
  }
  return seen;
}

/** What to try when the lesson works from outside. The same words every time. */
export function tryThis(lesson: Lesson, seen: Seen[]): string {
  const video = seen.some((s) => s.what === "video" && s.ok);
  return [
    "Hi there,",
    `Thanks for telling us. We tested "${lesson.title}" just now: the page opens${video ? " and its video is up and allowed to play on our site" : ""}. So the cause is most likely in the browser or the network.`,
    ["Please try these, one at a time:", "1. Reload the page.", "2. Open the lesson in a private window, or in another browser.",
      "3. Switch off ad blockers and any VPN for our site.", `4. Try another network. Some offices and colleges block ${video ? "YouTube" : "learning sites"}.`].join("\n"),
    "If it still doesn't work, open this request on your Help page and tell us which browser you use and what you see. A person will then look at it.",
    "The AI Academy team",
  ].join("\n\n");
}

export function faultHandler(site: string | null, open: Fetch = safeFetch): Handler {
  return async (task, ctx): Promise<HandlerResult> => {
    const t = routedFields.parse(task.input);
    const lesson = lessonSource.parse(ctx.source ?? null);
    if (!lesson) return { output: { tested: "unclear", why: "It names no lesson this person can open." }, handoffs: [{ type: "support.reply", input: t }] };
    const seen = await testLesson(lesson, site, open);
    const lines = seen.map((s) => s.text);
    const withTest: RoutedTicket = { ...t, site_test: [`Lesson: ${lesson.title} (${lesson.path})`, ...lines] };
    const broken = seen.filter((s) => s.ok === false);
    if (broken.length && ctx.desk) {
      const { sources } = gather(withTest, ctx.desk, ctx.memory);
      return {
        output: { tested: "broken", why: broken.map((s) => s.text).join(" ") },
        handoffs: [needsAnswer(withTest, ctx.desk, sources, `Ojas tested "${lesson.title}": ${broken.map((s) => s.text).join(" ")} It needs fixing.`)],
      };
    }
    const page = seen.find((s) => s.what === "page");
    const video = seen.find((s) => s.what === "video")!;
    const saysVideo = /\bvideo\b/i.test(`${t.subject}\n${t.body}`);
    const works = page?.ok === true && (video.ok === true || (!saysVideo && !lesson.video_ref && !lesson.resources.length));
    // Raised after Ada tried, it is still tested first: only a real fault, a result the test can't settle, or someone who
    // asked for a person (or marked it urgent) reaches the superadmin, with the test beside the request.
    if (!works || wantsPerson(t) || !ABOUT_LOADING.test(`${t.subject}\n${t.body}`)) {
      return { output: { tested: works ? "works" : "unclear", why: lines.join(" ") }, handoffs: [{ type: "support.reply", input: withTest }] };
    }
    return {
      output: { tested: "works", why: lines.join(" ") },
      handoffs: [{
        type: "fault.reply",
        input: {
          ...t, draft: tryThis(lesson, seen), draft_label: "Reply", to: "The person who asked for help",
          sections: [{ label: "They wrote", text: `${t.subject}\n\n${t.body}`.slice(0, 3000) }, { label: "Ojas tested the lesson", text: withTest.site_test!.join("\n") }],
          owner_brief: { title: `Tested: "${lesson.title}"`.slice(0, 120), summary: `${lines.join(" ")} The reply says what to try next. Approving answers the request.`.slice(0, 600), risk: "low" },
        },
      }],
    };
  };
}
