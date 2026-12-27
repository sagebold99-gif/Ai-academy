import { getCourse, isTestCourse } from "@/lib/lms/catalog";
import { OG_CONTENT_TYPE, OG_SIZE, brandOgImage, siteOgImage } from "@/lib/og";
import { SITE_NAME } from "@/lib/seo";

// The picture shown when someone shares a course link: the course's own title with the academy's name.
// No price on purpose: prices change, and a test price must never end up in a shared picture.
export const alt = `A course at ${SITE_NAME}`;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  // An unknown slug, a test course or a failed read gets the site-wide picture instead of an error.
  const course = await getCourse((await params).slug).catch(() => null);
  if (!course || isTestCourse(course)) return siteOgImage(SITE_NAME);
  return brandOgImage({ label: SITE_NAME, heading: course.title, line: "shipaiacademy.com" });
}
