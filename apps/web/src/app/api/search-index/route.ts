import { connection } from "next/server";
import { getSearchIndex } from "@/lib/lms/search-index";

/**
 * Course, module and lesson titles for the Ctrl+K palette. Public metadata only (see getSearchIndex); read at request
 * time, not at build, like the courses page. Browsers and the CDN may keep it for five minutes.
 */
export async function GET() {
  await connection();
  try {
    const index = await getSearchIndex();
    return Response.json(index, { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } });
  } catch {
    return Response.json({ courses: [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
