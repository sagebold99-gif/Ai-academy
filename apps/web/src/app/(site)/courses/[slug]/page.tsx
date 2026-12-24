import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, CalendarClock, Check, Clock, ExternalLink, GraduationCap, Layers, PlayCircle, Star, UserRound } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { CourseCover } from "@/components/lms/course-cover";
import { Curriculum } from "@/components/lms/curriculum";
import { PriceTag } from "@/components/lms/course-card";
import { getSessionUser } from "@/lib/auth/dal";
import { getCourse, getCourseExtras, isTestCourse, lessonOrder, type CourseDetail } from "@/lib/lms/catalog";
import type { CoursePublicExtras } from "@/lib/database.types";
import { getCourseProgress } from "@/lib/lms/learner";
import { LEVEL_LABEL, formatMinutes, pct } from "@/lib/lms/format";
import { formatINR, plural } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { enrollCourse } from "@/app/learn/actions";

export async function generateMetadata({ params }: PageProps<"/courses/[slug]">): Promise<Metadata> {
  const course = await getCourse((await params).slug);
  if (!course) return { title: "Course not found" };
  // Test courses open by link for testing, but search engines shouldn't list them.
  return { title: course.title, description: course.subtitle ?? undefined, ...(isTestCourse(course) ? { robots: { index: false, follow: false } } : {}) };
}

/** Paid checkout is closed until the seller's GSTIN and state are saved in Admin > Billing (bug B12). */
async function paidCheckoutOpen(): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("paid_checkout_open");
  return !error && data === true;
}

async function EnrollPanel({ course }: { course: CourseDetail }) {
  const user = await getSessionUser();
  const firstPreview = lessonOrder(course).find((l) => l.is_preview);
  const gst = Math.round(course.price_paise * 0.18);

  let body: React.ReactNode;
  let completedIds = new Set<string>();
  if (!user) {
    body = (
      <>
        <Link href={`/login?next=${encodeURIComponent(`/courses/${course.slug}`)}`} className={buttonVariants({ size: "lg", className: "w-full" })}>
          {course.price_paise === 0 ? "Sign in to start free" : "Sign in to preview"} <ArrowRight />
        </Link>
        <p className="text-center text-xs text-muted-foreground">Sign in with an email link. No password.</p>
      </>
    );
  } else {
    const prog = await getCourseProgress(course.id);
    completedIds = new Set([...prog.progress.values()].filter((p) => p.completed_at).map((p) => p.lesson_id));
    if (prog.enrollment) {
      const p = pct(prog.completed, course.lesson_count);
      body = (
        <>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{prog.enrollment.completed_at ? "Completed 🎉" : "Your progress"}</span>
            <span className="tabular-nums text-muted-foreground">{prog.completed}/{course.lesson_count} lessons</span>
          </div>
          <Progress value={p} />
          <Link href={`/learn/${course.slug}`} className={buttonVariants({ size: "lg", className: "w-full" })}>
            {prog.completed === 0 ? "Start learning" : "Continue learning"} <ArrowRight />
          </Link>
        </>
      );
    } else if (course.price_paise === 0) {
      body = (
        <ActionButton action={enrollCourse} fields={{ courseId: course.id, courseSlug: course.slug }} size="lg" buttonClassName="w-full" pendingText="Enrolling…">
          Enroll for free <ArrowRight />
        </ActionButton>
      );
    } else if (!(await paidCheckoutOpen())) {
      body = (
        <>
          <p className="text-sm text-muted-foreground">
            This course isn&apos;t on sale yet. Please check back soon.
          </p>
          {firstPreview && (
            <Link href={`/learn/${course.slug}/${firstPreview.slug}`} className={buttonVariants({ variant: "outline", className: "w-full" })}>
              <PlayCircle /> Watch free preview
            </Link>
          )}
        </>
      );
    } else {
      body = (
        <>
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{course.cohort_price_paise != null ? "Self-paced price" : "Price"}</dt><dd className="text-right tabular-nums">{formatINR(course.price_paise)}</dd>
            <dt className="text-muted-foreground">GST (18%, est.)</dt><dd className="text-right tabular-nums">{formatINR(gst)}</dd>
            <dt className="font-medium">Total</dt><dd className="text-right font-semibold tabular-nums">{formatINR(course.price_paise + gst)}</dd>
          </dl>
          <Link href={`/checkout/${course.slug}`} className={buttonVariants({ size: "lg", className: "w-full" })}>
            {course.cohort_price_paise != null ? "Buy self-paced" : "Buy now"} <ArrowRight />
          </Link>
          {course.cohort_price_paise != null && (
            <Link href={`/checkout/${course.slug}?tier=cohort`} className={buttonVariants({ size: "lg", variant: "secondary", className: "w-full" })}>
              Join the live cohort <ArrowRight />
            </Link>
          )}
          {firstPreview && (
            <Link href={`/learn/${course.slug}/${firstPreview.slug}`} className={buttonVariants({ variant: "outline", className: "w-full" })}>
              <PlayCircle /> Watch free preview
            </Link>
          )}
        </>
      );
    }
  }

  return { body, completedIds, signedIn: !!user };
}


/** Shown in place of the single price when the course also sells a live cohort. */
function Tiers({ course }: { course: CourseDetail }) {
  if (course.cohort_price_paise == null) return <div className="text-2xl"><PriceTag paise={course.price_paise} /></div>;
  const starts = course.cohort_starts_on
    ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${course.cohort_starts_on}T00:00:00Z`))
    : null;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="rounded-lg border border-border p-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium">Self-paced</span>
          <span className="text-lg"><PriceTag paise={course.price_paise} /></span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Every lesson and lab, the course discussion and the certificate, at your own pace.</p>
      </div>
      <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium">Live cohort</span>
          <span className="text-lg"><PriceTag paise={course.cohort_price_paise} /></span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Everything in self-paced, plus the cohort&apos;s live classes and 1:1 sessions with the instructor.
          {starts ? ` Starts ${starts}.` : ""}{course.cohort_seats ? ` ${course.cohort_seats} seats.` : ""}
        </p>
        {course.cohort_details && <p className="mt-1 whitespace-pre-line text-xs">{course.cohort_details}</p>}
      </div>
    </div>
  );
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
  const [panel, extras] = await Promise.all([EnrollPanel({ course }), getCourseExtras(course.id)]);
  const enrolledOrFree = (l: { is_preview: boolean }) => panel.signedIn && (l.is_preview || course.price_paise === 0);

  return (
    <>
      <section className="relative isolate overflow-hidden border-b border-border/60">
        <div className="bg-grid absolute inset-0 -z-10" />
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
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
            <div className="flex flex-wrap gap-1.5">{course.tags.map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}</div>
          </div>
          <aside className="lg:row-span-2">
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg shadow-primary/5 lg:sticky lg:top-24">
              <CourseCover accentName={course.accent} title={course.title} className="h-40" size="lg" />
              <div className="flex flex-col gap-4 p-5">
                <Tiers course={course} />
                {panel.body}
              </div>
            </div>
          </aside>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-10">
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
