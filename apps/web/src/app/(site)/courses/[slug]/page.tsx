import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowRight, CalendarClock, Check, Clock, ExternalLink, GraduationCap, Layers, PlayCircle, Star, Timer, UserRound, Users } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { CourseViewNote } from "@/components/suggest/course-view-note";
import { TrackOnMount } from "@/components/track-on-mount";
import { CourseCard } from "@/components/lms/course-card";
import { CourseCover } from "@/components/lms/course-cover";
import { Curriculum } from "@/components/lms/curriculum";
import { TierCompare, TierSummary, TIERS_ANCHOR, type TierKey } from "@/components/lms/tier-compare";
import { getSessionUser } from "@/lib/auth/dal";
import { getCatalog, getCourse, getCourseExtras, isTestCourse, lessonOrder, type CourseDetail } from "@/lib/lms/catalog";
import type { CoursePublicExtras } from "@/lib/database.types";
import { getCourseProgress } from "@/lib/lms/learner";
import { LEVEL_LABEL, formatMinutes, pct } from "@/lib/lms/format";
import { relatedCourses } from "@/lib/lms/related";
import { courseOffer, type CourseOffer } from "@/lib/lms/tiers";
import { TermTip } from "@/components/ui/tooltip";
import { PRICE_TERMS } from "@/lib/lms/price-terms";
import { formatINR, plural } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { enrollCourse } from "@/app/learn/actions";
import { JsonLd, OG_BASE, breadcrumbLd, courseMetaDescription, courseSeoTitle, organizationLd, personLd, siteUrl } from "@/lib/seo";

export async function generateMetadata({ params }: PageProps<"/courses/[slug]">): Promise<Metadata> {
  const course = await getCourse((await params).slug);
  if (!course) return { title: "Course not found" };
  // The <title> uses words people search for (lib/seo.tsx). Link previews keep the course's own name, which is also
  // what the preview picture (opengraph-image.tsx beside this file) shows.
  const description = courseMetaDescription(course);
  return {
    title: courseSeoTitle(course),
    description,
    alternates: { canonical: `/courses/${course.slug}` },
    // No `images` here on purpose: the picture comes from opengraph-image.tsx and twitter-image.tsx in this folder.
    openGraph: { ...OG_BASE, title: course.title, description, url: `/courses/${course.slug}` },
    twitter: { card: "summary_large_image", title: course.title, description },
    // Test courses open by link for testing, but search engines shouldn't list them.
    ...(isTestCourse(course) ? { robots: { index: false, follow: false } } : {}),
  };
}

/** Paid checkout is closed until the seller's GSTIN and state are saved in Admin > Billing (bug B12). */
async function paidCheckoutOpen(): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("paid_checkout_open");
  return !error && data === true;
}

type Ctas = { selfPaced: React.ReactNode; cohort: React.ReactNode };

async function EnrollPanel({ course, offer }: { course: CourseDetail; offer: CourseOffer }) {
  const user = await getSessionUser();
  const firstPreview = lessonOrder(course).find((l) => l.is_preview);
  const gst = Math.round(course.price_paise * 0.18);
  const preview = firstPreview && (
    <Link href={`/learn/${course.slug}/${firstPreview.slug}`} className={buttonVariants({ variant: "outline", className: "w-full" })}>
      <PlayCircle /> Watch free preview
    </Link>
  );

  let body: React.ReactNode;
  let ctas: Ctas = { selfPaced: null, cohort: null };
  let completedIds = new Set<string>();
  let enrolledTier: TierKey | null = null;
  if (!user) {
    const login = (label: string, variant?: "secondary") => (
      <Link href={`/login?next=${encodeURIComponent(`/courses/${course.slug}`)}`} className={buttonVariants({ size: "lg", variant, className: "w-full" })}>
        {label} <ArrowRight />
      </Link>
    );
    body = (
      <>
        {login(course.price_paise === 0 ? "Sign in to start free" : "Sign in to preview")}
        <p className="text-center text-xs text-muted-foreground">Sign in with an email link. No password.</p>
      </>
    );
    ctas = {
      selfPaced: login(course.price_paise === 0 ? "Sign in to start free" : "Sign in to choose self-paced", "secondary"),
      cohort: offer.cohort ? login("Sign in to join the cohort") : null,
    };
  } else {
    const prog = await getCourseProgress(course.id);
    completedIds = new Set([...prog.progress.values()].filter((p) => p.completed_at).map((p) => p.lesson_id));
    if (prog.enrollment) {
      enrolledTier = prog.enrollment.tier === "cohort" ? "cohort" : "self_paced";
      const p = pct(prog.completed, course.lesson_count);
      const go = (
        <Link href={`/learn/${course.slug}`} className={buttonVariants({ size: "lg", className: "w-full" })}>
          {prog.completed === 0 ? "Start learning" : "Continue learning"} <ArrowRight />
        </Link>
      );
      body = (
        <>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{prog.enrollment.completed_at ? "Completed 🎉" : "Your progress"}</span>
            <span className="tabular-nums text-muted-foreground">{prog.completed}/{course.lesson_count} lessons</span>
          </div>
          <Progress value={p} />
          {offer.cohort && <p className="text-xs text-muted-foreground">Your plan: {enrolledTier === "cohort" ? "Live cohort" : "Self-paced"}</p>}
          {go}
        </>
      );
      // Moving from self-paced to the cohort is a manual step for now (docs/course-tiers.md), through the Help page.
      const move = offer.cohort && (
        <Link href="/dashboard/help" className={buttonVariants({ variant: "outline", className: "w-full" })}>Ask to move to the cohort</Link>
      );
      ctas = enrolledTier === "cohort" ? { selfPaced: null, cohort: go } : { selfPaced: go, cohort: move || null };
    } else {
      // Paid checkout is closed until the seller's details are saved; only ask when something here is paid.
      const needsCheckout = course.price_paise > 0 || offer.cohort != null;
      const open = needsCheckout && (await paidCheckoutOpen());
      const notOnSale = <p className="text-sm text-muted-foreground">Not on sale yet. Please check back soon.</p>;
      const cohortCta = offer.cohort
        ? (open
            ? <Link href={`/checkout/${course.slug}?tier=cohort`} className={buttonVariants({ size: "lg", className: "w-full" })}>Join the live cohort <ArrowRight /></Link>
            : notOnSale)
        : null;
      if (course.price_paise === 0) {
        const enroll = (
          <ActionButton action={enrollCourse} fields={{ courseId: course.id, courseSlug: course.slug }} size="lg" buttonClassName="w-full" pendingText="Enrolling…">
            Enroll for free <ArrowRight />
          </ActionButton>
        );
        body = <>{enroll}{offer.cohort && open && cohortCta}</>;
        ctas = { selfPaced: enroll, cohort: cohortCta };
      } else if (!open) {
        body = (
          <>
            <p className="text-sm text-muted-foreground">
              This course isn&apos;t on sale yet. Please check back soon.
            </p>
            {preview}
          </>
        );
        ctas = { selfPaced: notOnSale, cohort: cohortCta };
      } else {
        const buySelf = (variant?: "secondary") => (
          <Link href={`/checkout/${course.slug}`} className={buttonVariants({ size: "lg", variant, className: "w-full" })}>
            {offer.cohort ? "Buy self-paced" : "Buy now"} <ArrowRight />
          </Link>
        );
        body = (
          <>
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{offer.cohort ? "Self-paced price" : "Price"}</dt><dd className="text-right tabular-nums">{formatINR(course.price_paise)}</dd>
              <dt className="text-muted-foreground"><TermTip content={PRICE_TERMS.gstEstimate}>GST</TermTip> (18%, est.)</dt><dd className="text-right tabular-nums">{formatINR(gst)}</dd>
              <dt className="font-medium">Total</dt><dd className="text-right font-semibold tabular-nums">{formatINR(course.price_paise + gst)}</dd>
            </dl>
            {offer.cohort ? <>{cohortCta}{buySelf("secondary")}</> : buySelf()}
            {preview}
          </>
        );
        ctas = { selfPaced: buySelf(offer.cohort ? "secondary" : undefined), cohort: cohortCta };
      }
    }
  }

  return { body, ctas, completedIds, enrolledTier, signedIn: !!user };
}

function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 ${className ?? ""}`} aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`size-4 ${i <= Math.round(value) ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"}`} />
      ))}
    </span>
  );
}

/** Only what the instructor saved. No profile saved: just the name, if the course has one. */
function AboutInstructor({ name, extras }: { name: string | null; extras: CoursePublicExtras }) {
  const p = extras.instructor;
  if (!p && !name) return null;
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <h2 className="mb-3 text-lg font-semibold tracking-tight">About the instructor</h2>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><UserRound className="size-5" /></span>
        <div className="flex min-w-0 flex-col gap-1">
          {name && <p className="font-medium">{name}</p>}
          {p?.headline && <p className="text-sm text-muted-foreground">{p.headline}</p>}
          {p?.bio && <p className="mt-2 whitespace-pre-line text-sm">{p.bio}</p>}
          {p?.link_url && (
            <a href={p.link_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-flex w-fit items-center gap-1 text-sm text-primary hover:underline">
              Profile <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

/** Approved reviews only. Nothing at all until the first one is approved: no empty stars, no "0 reviews". */
function Reviews({ extras }: { extras: CoursePublicExtras }) {
  if (extras.review_count === 0 || extras.reviews.length === 0) return null;
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">What learners say</h2>
        <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          {extras.rating_avg != null && <Stars value={extras.rating_avg} />}
          {extras.rating_avg?.toFixed(1)} from {plural(extras.review_count, "review")}
        </span>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {extras.reviews.map((r) => (
          <li key={`${r.author}-${r.created_at}`} className="flex flex-col gap-2 rounded-xl border border-border p-4">
            <Stars value={r.rating} />
            <p className="whitespace-pre-line text-sm">{r.body}</p>
            <p className="text-xs text-muted-foreground">{r.author}</p>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">Reviews come from enrolled learners who finished at least one lesson.</p>
    </section>
  );
}

async function CourseContent({ params }: { params: PageProps<"/courses/[slug]">["params"] }) {
  const course = await getCourse((await params).slug);
  if (!course) notFound();
  // The cohort's "Starts"/"Started" label reads today's date, so this part renders per request.
  await connection();
  const offer = courseOffer(course);
  const [panel, extras, catalog] = await Promise.all([
    EnrollPanel({ course, offer }),
    getCourseExtras(course.id),
    // The shared, cached catalogue (no extra query per visitor). If it can't be read the page still renders,
    // without the links that depend on it.
    getCatalog().catch(() => null),
  ]);
  // A free course points to the courses that sell a live cohort, so "free" is never read as live teaching.
  const cohortCourses = catalog && offer.selfPaced.free && !offer.cohort
    ? catalog.courses.filter((c) => c.id !== course.id && c.cohort_price_paise != null).map((c) => ({ slug: c.slug, title: c.title }))
    : [];
  const related = catalog ? relatedCourses(catalog, course.id) : [];
  const enrolledOrFree = (l: { is_preview: boolean }) => panel.signedIn && (l.is_preview || course.price_paise === 0);

  // Course details for Google's course results. No price: prices change (and test prices may be live).
  const courseLd = isTestCourse(course)
    ? null
    : {
        "@context": "https://schema.org",
        "@type": "Course",
        name: course.title,
        description: course.subtitle ?? course.title,
        url: `${siteUrl()}/courses/${course.slug}`,
        provider: organizationLd(),
        // The instructor as shown under "About the instructor": the saved name, plus the headline and profile link if any.
        ...(course.instructor_name
          ? { instructor: personLd({ name: course.instructor_name, headline: extras.instructor?.headline, link: extras.instructor?.link_url }) }
          : {}),
      };
  const trailLd = isTestCourse(course)
    ? null
    : breadcrumbLd([{ name: "Home", path: "/" }, { name: "Courses", path: "/courses" }, { name: course.title, path: `/courses/${course.slug}` }]);
  return (
    <>
      {courseLd && trailLd && <JsonLd data={[courseLd, trailLd]} />}
      {/* Test courses are left out of both: they are for testing, not for ads or suggestions. */}
      {!isTestCourse(course) && (
        <>
          {/* Passed to Google and Meta only for visitors who allowed advertising cookies (docs/marketing-tracking.md). */}
          <TrackOnMount event="view_course" course={course.slug} />
          {/* Signed-in learners only: remembers which course pages they open (docs/automation/warm-learners.md). */}
          {panel.signedIn && <CourseViewNote slug={course.slug} />}
        </>
      )}
      <section className="relative isolate overflow-hidden border-b border-border/60">
        <div className="bg-grid absolute inset-0 -z-10" />
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex flex-col gap-5">
            {course.paths[0] && (
              <Link href={`/paths/${course.paths[0].slug}`} className="w-fit text-sm font-medium text-primary hover:underline">
                Part of {course.paths[0].title}
              </Link>
            )}
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{course.title}</h1>
            <p className="max-w-2xl text-lg text-muted-foreground">{course.subtitle}</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><GraduationCap className="size-4" />{LEVEL_LABEL[course.level]}</span>
              <span className="inline-flex items-center gap-1.5"><Layers className="size-4" />{plural(course.module_count, "module")} · {plural(course.lesson_count, "lesson")}</span>
              <span className="inline-flex items-center gap-1.5"><Clock className="size-4" />{formatMinutes(course.total_minutes)}</span>
              {course.instructor_name && <span className="inline-flex items-center gap-1.5"><UserRound className="size-4" />{course.instructor_name}</span>}
              {extras.review_count > 0 && extras.rating_avg != null && (
                <span className="inline-flex items-center gap-1.5"><Star className="size-4 fill-amber-400 text-amber-400" />{extras.rating_avg.toFixed(1)} ({plural(extras.review_count, "review")})</span>
              )}
            </div>
            {extras.next_live && (
              <p className="inline-flex flex-wrap items-center gap-1.5 text-sm">
                <CalendarClock className="size-4 text-primary" /> Next live class: {extras.next_live.title},{" "}
                <LocalTime iso={extras.next_live.starts_at} />
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {offer.cohort ? (
                <a href={`#${TIERS_ANCHOR}`} className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Users className="size-3.5" aria-hidden /> Self-paced or live cohort
                </a>
              ) : (
                <Badge variant="outline"><Timer className="mr-1 size-3.5" aria-hidden />{offer.selfPaced.free ? "Free · self-paced" : "Self-paced"}</Badge>
              )}
              {course.tags.map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}
            </div>
          </div>
          <aside className="lg:row-span-2">
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg shadow-primary/5 lg:sticky lg:top-24">
              <CourseCover accentName={course.accent} title={course.title} slug={course.slug} className="h-40 sm:h-60 lg:h-40" size="lg" />
              <div className="flex flex-col gap-4 p-5">
                <TierSummary offer={offer} />
                {panel.body}
              </div>
            </div>
          </aside>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-10">
          <TierCompare offer={offer} ctas={panel.ctas} enrolledTier={panel.enrolledTier} cohortCourses={cohortCourses} />
          <section className="rounded-2xl border border-border bg-card p-6">
            <h2 className="mb-4 text-lg font-semibold tracking-tight">What you will learn</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {course.outcomes.map((o) => (
                <li key={o} className="flex gap-2 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-success" />{o}</li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="mb-2 text-lg font-semibold tracking-tight">About this course</h2>
            <p className="text-muted-foreground">{course.description}</p>
          </section>
          <section>
            <div className="mb-4 flex items-end justify-between">
              <h2 className="text-lg font-semibold tracking-tight">Curriculum</h2>
              <span className="text-sm text-muted-foreground">{course.lesson_count} lessons · {formatMinutes(course.total_minutes)}</span>
            </div>
            <Curriculum course={course} completed={panel.completedIds} canOpen={enrolledOrFree} />
          </section>
          <AboutInstructor name={course.instructor_name} extras={extras} />
          <Reviews extras={extras} />
        </div>
      </div>
      {related.length > 0 && (
        <section className="border-t border-border/60">
          <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
            <div className="mb-6 flex items-end justify-between gap-4">
              <h2 className="text-lg font-semibold tracking-tight">Related courses</h2>
              <Link href="/courses" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                All courses <ArrowRight className="size-4" />
              </Link>
            </div>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((c) => <CourseCard key={c.id} course={c} />)}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

export default function CoursePage({ params }: PageProps<"/courses/[slug]">) {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6"><Skeleton className="h-64" /></div>}>
      <CourseContent params={params} />
    </Suspense>
  );
}
