/**
 * Which other courses a course page links to under "Related courses". Pure (no I/O), so it can be unit-tested.
 * It works on the public catalogue (getCatalog), which already holds only published, non-test courses.
 * Courses that share a learning path with this one come first, in path order; then the rest in catalogue order.
 */
type Listed = { id: string };

export function relatedCourses<C extends Listed>(
  catalog: { courses: C[]; paths: { courses: Listed[] }[] },
  courseId: string,
  limit = 3,
): C[] {
  const byId = new Map(catalog.courses.map((c) => [c.id, c]));
  const picked = new Map<string, C>();
  const add = (id: string) => {
    const course = byId.get(id);
    if (course && id !== courseId && !picked.has(id)) picked.set(id, course);
  };
  for (const path of catalog.paths) {
    if (path.courses.some((c) => c.id === courseId)) path.courses.forEach((c) => add(c.id));
  }
  catalog.courses.forEach((c) => add(c.id));
  return [...picked.values()].slice(0, Math.max(0, limit));
}
