import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Skeleton } from "@/components/ui/skeleton";
import { CourseCard } from "@/components/lms/course-card";
import { PathCard } from "@/components/lms/path-card";
import { getCatalog } from "@/lib/lms/catalog";
import { JsonLd, OG_BASE, SITE_OG_IMAGE, breadcrumbLd } from "@/lib/seo";

const TITLE = "AI Engineering Courses: LLMs, RAG, Agents, ML and Data Science";
// Says only what holds for every course listed: each one has a self-paced plan (src/lib/lms/tiers.ts).
const DESCRIPTION =
  "AI engineering courses and learning paths for working engineers: LLMs, RAG, agentic systems, machine learning and data science. Learn at your own pace.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/courses" },
  // Setting openGraph here replaces the root layout's, so the type, locale and preview image are stated again.
  openGraph: { ...OG_BASE, title: TITLE, description: DESCRIPTION, url: "/courses", images: [SITE_OG_IMAGE] },
};

async function List() {
  await connection();
  const { courses, paths } = await getCatalog();
  return (
    <div className="flex flex-col gap-12">
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Learning paths</h2>
        {paths.map((p) => <PathCard key={p.id} path={p} />)}
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">All courses <span className="text-muted-foreground">({courses.length})</span></h2>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c) => <CourseCard key={c.id} course={c} />)}
        </div>
      </section>
    </div>
  );
}

export default function CoursesPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Courses", path: "/courses" }])} />
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">AI engineering courses for working engineers</h1>
        <p className="mt-1 text-muted-foreground">Guided learning paths and standalone courses that you take at your own pace.</p>
      </div>
      <Suspense fallback={<div className="grid gap-6"><Skeleton className="h-64" /><Skeleton className="h-72" /></div>}>
        <List />
      </Suspense>
    </div>
  );
}
