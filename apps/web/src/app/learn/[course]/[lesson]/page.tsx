import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ExternalLink, Lock, Menu, SquareTerminal } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Logo } from "@/components/brand";
import { SearchButton } from "@/components/search-button";
import { ThemeToggle } from "@/components/theme";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tooltip } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { Markdown } from "@/components/markdown";
import { LessonIcon } from "@/components/lms/lesson-icon";
import { CompleteButton, KeyNav, VideoPlayer, ViewTracker } from "@/components/lms/player-client";
import { QuizRunner } from "@/components/lms/quiz-runner";
import { LearnMoreSection } from "@/components/lms/learn-more-section";
import { TutorBox } from "@/components/lms/tutor";
import { requireUser } from "@/lib/auth/dal";
import { getCourse, lessonOrder, type CourseDetail } from "@/lib/lms/catalog";
import { getCourseProgress, getLessonPayload } from "@/lib/lms/learner";
import { KIND_LABEL, formatMinutes, pct, progressTip } from "@/lib/lms/format";
import { cn, formatINR } from "@/lib/utils";
import { SITE_NAME } from "@/lib/seo";
import { lessonUrl } from "@/lib/share-links";
import { CopyLinkButton } from "@/components/copy-link-button";
import { enrollCourse } from "@/app/learn/actions";
import { r2KeyFor } from "@/lib/video/r2";

type Resource = { label: string; url: string };

const asResources = (raw: unknown): Resource[] =>
  (Array.isArray(raw) ? raw : []).filter(
    (r): r is Resource => !!r && typeof r === "object" && typeof (r as Resource).url === "string" && typeof (r as Resource).label === "string" && /^https:\/\//.test((r as Resource).url),
  );

/** The id of a YouTube watch or short link, so it can play on the page; null for anything else. */
function youtubeId(url: string): string | null {
  const m = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[&#?/].*)?$/.exec(url);
  return m ? m[1] : null;
}

/** Resources that are YouTube videos, shown as players under the lesson. */
const watchVideos = (raw: unknown) =>
  asResources(raw).flatMap((r) => { const id = youtubeId(r.url); return id ? [{ id, label: r.label }] : []; });

/** Every other resource stays a link. */
const linkResources = (raw: unknown) => asResources(raw).filter((r) => !youtubeId(r.url));


type Params = PageProps<"/learn/[course]/[lesson]">["params"];

export async function generateMetadata({ params }: PageProps<"/learn/[course]/[lesson]">): Promise<Metadata> {
  const { course: cs, lesson: ls } = await params;
  const course = await getCourse(cs);
  const order = course ? lessonOrder(course) : [];
  const idx = order.findIndex((l) => l.slug === ls);
  const lesson = order[idx];
  if (!course || !lesson) return { title: "Lesson", robots: { index: false } };
  // Lessons stay out of search results (they sit behind sign-in), but a shared link gets a proper preview and one
  // canonical address on the site's own domain.
  const title = `${lesson.title} · ${course.title}`;
  const url = lessonUrl(course.slug, lesson.slug);
  const description = `Lesson ${idx + 1} of ${order.length} in ${course.title}, module "${lesson.moduleTitle}".${course.subtitle ? ` ${course.subtitle}` : ""}`;
  return {
    title,
    description,
    robots: { index: false },
    alternates: { canonical: url },
    openGraph: { type: "article", title, description, url, siteName: SITE_NAME, locale: "en_IN" },
    twitter: { card: "summary_large_image", title, description },
  };
}

function Sidebar({ course, currentId, completed, enrolled }: { course: CourseDetail; currentId: string; completed: Set<string>; enrolled: boolean }) {
  return (
    <nav aria-label="Course content" className="flex flex-col gap-5">
      {course.modules.map((m, i) => (
        <div key={m.id}>
          <p className="mb-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {i + 1}. {m.title}
          </p>
          <ol className="flex flex-col gap-0.5">
            {m.lessons.map((l) => {
              const active = l.id === currentId;
              const done = completed.has(l.id);
              return (
                <li key={l.id}>
                  <Link href={`/learn/${course.slug}/${l.slug}`} aria-current={active ? "page" : undefined}
                    className={cn("flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm transition-colors",
                      active ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
                    {done ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <LessonIcon kind={l.kind} />}
                    <span className="min-w-0 flex-1 truncate">{l.title}</span>
                    {!enrolled && !l.is_preview ? <Lock className="size-3.5 opacity-60" aria-label="Locked" /> : <span className="text-xs tabular-nums opacity-70">{l.duration_minutes}m</span>}
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </nav>
  );
}

async function Player({ params }: { params: Params }) {
  const { course: courseSlug, lesson: lessonSlug } = await params;
  await requireUser(`/learn/${courseSlug}/${lessonSlug}`);
  const course = await getCourse(courseSlug);
  if (!course) notFound();
  const order = lessonOrder(course);
  const idx = order.findIndex((l) => l.slug === lessonSlug);
  if (idx < 0) notFound();
  const lesson = order[idx];
  const prev = order[idx - 1];
  const next = order[idx + 1];
  const href = (s: string) => `/learn/${course.slug}/${s}`;

  const [prog, payload] = await Promise.all([getCourseProgress(course.id), getLessonPayload(lesson.id)]);
  const completed = new Set([...prog.progress.values()].filter((p) => p.completed_at).map((p) => p.lesson_id));
  const enrolled = !!prog.enrollment;
  const unlocked = payload.content !== null; // RLS is the source of truth for access
  const isDone = completed.has(lesson.id);
  const coursePct = pct(prog.completed, course.lesson_count);

  return (
    <div className="flex min-h-screen flex-1 flex-col">
      <ViewTracker lessonId={lesson.id} enabled={enrolled && unlocked} />
      <KeyNav prev={prev && href(prev.slug)} next={next && href(next.slug)} />

      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="flex h-14 items-center gap-3 px-3 sm:px-4">
          <Link href={`/courses/${course.slug}`} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Back to course">
            <ArrowLeft />
          </Link>
          <div className="hidden lg:block"><Logo href="/dashboard" /></div>
          <span className="hidden h-5 w-px bg-border lg:block" />
          <p className="min-w-0 flex-1 truncate text-sm font-medium">{course.title}</p>
          {enrolled && (
            <Tooltip side="bottom" className="hidden sm:inline-flex" content={progressTip(prog.completed, course.lesson_count)}>
              <button type="button" aria-label={`Course progress: ${coursePct}%`}
                className="flex w-48 items-center gap-2 rounded-md px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Progress value={coursePct} />
                <span className="text-xs tabular-nums text-muted-foreground">{coursePct}%</span>
              </button>
            </Tooltip>
          )}
          <Link href="/playground" target="_blank" className={buttonVariants({ variant: "ghost", size: "sm", className: "hidden md:inline-flex" })} title="Open the coding playground in a new tab">
            <SquareTerminal /> Playground
          </Link>
          <SearchButton compact />
          <ThemeToggle />
          {enrolled && (
            <Link href={`/dashboard/courses/${course.slug}`} className={buttonVariants({ variant: "ghost", size: "sm", className: "hidden md:inline-flex" })}>Live & assignments</Link>
          )}
          <Link href="/dashboard" className={buttonVariants({ variant: "outline", size: "sm", className: "hidden sm:inline-flex" })}>Dashboard</Link>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="hidden w-80 shrink-0 border-r border-border lg:block">
          <div className="sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto p-4">
            <Sidebar course={course} currentId={lesson.id} completed={completed} enrolled={enrolled} />
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <details className="group border-b border-border lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
              <Menu className="size-4" /> Course content
              <span className="ml-auto text-xs text-muted-foreground">Lesson {idx + 1} of {order.length}</span>
              <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="max-h-[60vh] overflow-y-auto px-2 pb-4">
              <Sidebar course={course} currentId={lesson.id} completed={completed} enrolled={enrolled} />
            </div>
          </details>

          <article key={lesson.id} className="animate-fade-up mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-8">
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">{lesson.moduleTitle} · Lesson {idx + 1} of {order.length}</p>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{lesson.title}</h1>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="gap-1"><LessonIcon kind={lesson.kind} className="size-3" />{KIND_LABEL[lesson.kind]}</Badge>
                <Badge variant="outline">{formatMinutes(lesson.duration_minutes)}</Badge>
                {lesson.is_preview && !enrolled && <Badge>Free preview</Badge>}
                {isDone && <Badge className="bg-success/15 text-success">Completed</Badge>}
                <CopyLinkButton url={lessonUrl(course.slug, lesson.slug)} label="Copy lesson link" className="ml-auto" />
              </div>
            </div>

            {!unlocked ? (
              <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border bg-muted/30 px-6 py-14 text-center">
                <span className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary"><Lock className="size-5" /></span>
                <div>
                  <p className="font-semibold">This lesson is locked</p>
                  <p className="text-sm text-muted-foreground">
                    {course.price_paise === 0 ? "Enroll for free to unlock every lesson and track your progress." : `Unlock the full course for ${formatINR(course.price_paise)} + GST.`}
                  </p>
                </div>
                {course.price_paise === 0 ? (
                  <ActionButton action={enrollCourse} fields={{ courseId: course.id, courseSlug: course.slug }} pendingText="Enrolling…">Enroll for free</ActionButton>
                ) : (
                  <Link href={`/checkout/${course.slug}`} className={buttonVariants()}>Buy the course</Link>
                )}
              </div>
            ) : (
              <>
                {payload.content?.video_provider && payload.content.video_ref && (
                  <VideoPlayer provider={payload.content.video_provider}
                    // Course videos on R2 play through short-lived signed links (api/video), never the stored address.
                    refId={payload.content.video_provider === "url" && r2KeyFor(payload.content.video_ref) ? `/api/video/${lesson.id}` : payload.content.video_ref}
                    title={lesson.title}
                    lessonId={lesson.id} resumeAt={prog.progress.get(lesson.id)?.last_position_seconds ?? null} track={enrolled} />
                )}
                {payload.content?.body_md && <Markdown>{payload.content.body_md}</Markdown>}
                {watchVideos(payload.content?.resources).length > 0 && (
                  <div className="flex flex-col gap-4">
                    <p className="text-sm font-semibold">Watch</p>
                    {watchVideos(payload.content?.resources).map((v) => (
                      <figure key={v.id} className="flex flex-col gap-2">
                        <VideoPlayer provider="youtube" refId={v.id} title={v.label} lessonId={lesson.id} resumeAt={null} track={false} />
                        <figcaption className="text-xs text-muted-foreground">{v.label.replace(/^Video:\s*/, "")}</figcaption>
                      </figure>
                    ))}
                  </div>
                )}
                {linkResources(payload.content?.resources).length > 0 && (
                  <div className="rounded-xl border border-border p-4">
                    <p className="mb-2 text-sm font-semibold">Resources</p>
                    <ul className="flex flex-col gap-1.5 text-sm">
                      {linkResources(payload.content?.resources).map((r) => (
                        <li key={r.url}>
                          <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline">
                            <ExternalLink className="size-3.5" />{r.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {lesson.kind !== "quiz" && (
                  <Suspense fallback={null}>
                    <LearnMoreSection lessonId={lesson.id} />
                  </Suspense>
                )}
                {lesson.kind === "quiz" && (
                  <QuizRunner key={lesson.id} lessonId={lesson.id} questions={payload.questions} passPct={lesson.pass_pct}
                    nextHref={next && href(next.slug)} enrolled={enrolled} lastAttempt={payload.lastAttempt} />
                )}
                {!enrolled && (
                  <div className="flex flex-col items-start gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center">
                    <p className="flex-1 text-sm">You are viewing a free preview. Enroll to save progress and unlock every lesson.</p>
                    {course.price_paise === 0 ? (
                      <ActionButton action={enrollCourse} fields={{ courseId: course.id, courseSlug: course.slug }} size="sm" pendingText="Enrolling…">Enroll free</ActionButton>
                    ) : (
                      <Link href={`/checkout/${course.slug}`} className={buttonVariants({ size: "sm" })}>Buy the course</Link>
                    )}
                  </div>
                )}
              </>
            )}

            <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-6">
              {prev ? (
                <Link href={href(prev.slug)} className={buttonVariants({ variant: "ghost" })} title="Previous (←)">
                  <ArrowLeft /> <span className="hidden max-w-48 truncate sm:inline">{prev.title}</span><span className="sm:hidden">Previous</span>
                </Link>
              ) : <span />}
              {enrolled && unlocked && lesson.kind !== "quiz" ? (
                <CompleteButton lessonId={lesson.id} completed={isDone} nextHref={next && href(next.slug)} />
              ) : next ? (
                <Link href={href(next.slug)} className={buttonVariants({ variant: "outline" })} title="Next (→)">
                  <span className="hidden max-w-48 truncate sm:inline">{next.title}</span><span className="sm:hidden">Next</span> <ArrowRight />
                </Link>
              ) : prog.enrollment?.completed_at ? (
                <Link href="/dashboard" className={buttonVariants()}>Course complete · back to dashboard</Link>
              ) : null}
            </div>
            {enrolled && unlocked && (
              <Suspense fallback={null}>
                <TutorBox lessonId={lesson.id} />
              </Suspense>
            )}
          </article>
        </main>
      </div>
    </div>
  );
}

function PlayerSkeleton() {
  return (
    <div className="flex flex-1 flex-col">
      <div className="h-14 border-b border-border" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8">
        <Skeleton className="h-5 w-48" /><Skeleton className="h-9 w-3/4" /><Skeleton className="aspect-video w-full" />
      </div>
    </div>
  );
}

export default function LessonPage({ params }: PageProps<"/learn/[course]/[lesson]">) {
  return (
    <Suspense fallback={<PlayerSkeleton />}>
      <Player params={params} />
    </Suspense>
  );
}
