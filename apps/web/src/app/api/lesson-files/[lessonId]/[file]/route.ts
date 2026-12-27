import type { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth/dal";
import { downloadName, LESSON_FILES_BUCKET, lessonFileUrl, parseLessonFileUrl } from "@/lib/lms/lesson-files";
import { fileExtension } from "@/lib/lms/live-materials";
import { createClient } from "@/lib/supabase/server";

// A file from a lesson's resources, for whoever may open that lesson. The storage rules decide (can_read_lesson_file):
// the course's editors, and learners who can open the lesson while its resources list the file. The answer is a
// redirect to a link that stops working after 10 minutes. A shared link asks for sign-in first.

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const SHOWN = new Set(["pdf", "png", "jpg", "jpeg", "webp", "txt"]);

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/lesson-files/[lessonId]/[file]">) {
  const { lessonId, file } = await ctx.params;
  const url = lessonFileUrl(lessonId, file);
  const asked = parseLessonFileUrl(url);
  if (!asked) return new Response("Not found", { status: 404, headers: NO_STORE });
  if (!(await getSessionUser())) {
    return new Response(null, { status: 302, headers: { ...NO_STORE, Location: `/login?next=${encodeURIComponent(url)}` } });
  }
  const supabase = await createClient();
  const { data } = await supabase.storage
    .from(LESSON_FILES_BUCKET)
    .createSignedUrl(`${asked.lessonId}/${asked.name}`, 60 * 10, SHOWN.has(fileExtension(asked.name)) ? {} : { download: downloadName(asked.name) });
  // No such file, or this person may not open it. Same answer for both.
  if (!data?.signedUrl) return new Response("Not found", { status: 404, headers: NO_STORE });
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: data.signedUrl } });
}
