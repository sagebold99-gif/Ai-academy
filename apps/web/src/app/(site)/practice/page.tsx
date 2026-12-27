import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TOPICS } from "@/lib/practice/problems";
import { getCodingProfile } from "@/lib/practice/profile";
import { PracticeList } from "./practice-list";

const description = `Free practice for AI engineers in ${Object.keys(TOPICS).length} modules, from Python, NumPy, pandas and SQL to machine learning and retrieval, on HackerRank, LeetCode, Deep-ML and more.`;
export const metadata: Metadata = {
  title: "Coding practice",
  description,
  alternates: { canonical: "/practice" },
  openGraph: { title: "Coding practice", description },
};

async function MyList() {
  const profile = await getCodingProfile();
  return <PracticeList done={profile?.done ?? null} />;
}

/** Links to problems on outside sites (docs/coding-practice.md). The list is public; ticks need an account. */
export default function PracticePage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Coding practice</h1>
        <p className="max-w-3xl text-muted-foreground">
          Problems picked for the coding you do as an AI engineer, on the sites interviewers know. They&apos;re free, and
          each one opens on its own site, where you may need a free account. To try an idea first, use our{" "}
          <Link href="/playground" className="text-primary hover:underline">playground</Link>. Open a module to see its problems.
        </p>
      </header>
      <Suspense fallback={<PracticeList done={null} />}><MyList /></Suspense>
      <p className="text-xs text-muted-foreground">
        We aren&apos;t connected with or endorsed by these sites. Their names belong to them, and their own terms apply when you use them.
      </p>
    </div>
  );
}
