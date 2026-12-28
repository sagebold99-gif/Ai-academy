/**
 * Courses with a cover picture of their own, by slug: the drawing is `public/covers/<slug>.svg` and the text here is
 * what a screen reader says for it. A course that isn't listed keeps the icon of its accent colour.
 * How they are drawn, and how to add one: brand/course-covers/README.md.
 */
export const COURSE_ART: Readonly<Record<string, string>> = {
  "computer-vision": "Drawing of a camera over a grape packing line, marking each bunch and one bad grape",
  "data-science": "Drawing of jars of dal on a shop shelf, rising like a bar chart",
  "databases-in-practice": "Drawing of a homestay by the water, standing on layers of a database",
  "machine-learning": "Drawing of a loan form going through a decision tree to a yes",
};

export function courseArt(slug: string | undefined): { src: string; alt: string } | null {
  if (!slug || !Object.hasOwn(COURSE_ART, slug)) return null;
  return { src: `/covers/${slug}.svg`, alt: COURSE_ART[slug] };
}
