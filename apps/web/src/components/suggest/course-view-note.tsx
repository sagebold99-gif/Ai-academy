"use client";
import { useEffect, useRef } from "react";
import { noteCourseView } from "@/app/(app)/suggestion-actions";

/**
 * Rendered only for a signed-in person: notes once per page view that they opened this course page (or its
 * checkout). Used to suggest the course they look at most (docs/automation/warm-learners.md). Shows nothing.
 */
export function CourseViewNote({ slug, checkout = false }: { slug: string; checkout?: boolean }) {
  const noted = useRef<string | null>(null);
  useEffect(() => {
    const key = `${slug}:${checkout}`;
    if (noted.current === key) return;
    noted.current = key;
    void noteCourseView(slug, checkout);
  }, [slug, checkout]);
  return null;
}
