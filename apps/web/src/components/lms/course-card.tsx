import Link from "next/link";
import { Clock, Layers, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { CourseCover } from "@/components/lms/course-cover";
import type { CourseCard as CourseCardData } from "@/lib/lms/catalog";
import { LEVEL_LABEL, formatMinutes, pct } from "@/lib/lms/format";
import { TermTip } from "@/components/ui/tooltip";
import { PRICE_TERMS } from "@/lib/lms/price-terms";
import { formatINR } from "@/lib/utils";

/** A price with "+ GST". `explain` makes "GST" a tooltip; leave it off inside links (a button can't sit in a link). */
export function PriceTag({ paise, explain }: { paise: number; explain?: boolean }) {
  if (paise === 0) return <span className="font-semibold text-success">Free</span>;
  return (
    <span className="font-semibold">
      {formatINR(paise)}{" "}
      <span className="text-xs font-normal text-muted-foreground">
        + {explain ? <TermTip content={PRICE_TERMS.gst}>GST</TermTip> : "GST"}
      </span>
    </span>
  );
}

export function CourseCard({ course, completed, href }: { course: CourseCardData; completed?: number; href?: string }) {
  const progress = completed !== undefined ? pct(completed, course.lesson_count) : null;
  return (
    <Link href={href ?? `/courses/${course.slug}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-lg hover:shadow-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <CourseCover accentName={course.accent} title={course.title} slug={course.slug} className="h-36" label={LEVEL_LABEL[course.level]} />
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex flex-wrap gap-1.5">
          {course.cohort_price_paise != null && (
            <Badge className="gap-1"><Users className="size-3" aria-hidden />Live cohort</Badge>
          )}
          {course.tags.slice(0, course.cohort_price_paise != null ? 2 : 3).map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}
        </div>
        <div className="flex-1">
          <h3 className="font-semibold leading-snug tracking-tight group-hover:text-primary">{course.title}</h3>
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{course.subtitle}</p>
        </div>
        {progress !== null ? (
          <div className="flex items-center gap-3">
            <Progress value={progress} />
            <span className="text-xs font-medium tabular-nums text-muted-foreground">{progress}%</span>
          </div>
        ) : (
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-3 text-muted-foreground">
              <span className="inline-flex items-center gap-1"><Layers className="size-3.5" />{course.lesson_count} lessons</span>
              <span className="inline-flex items-center gap-1"><Clock className="size-3.5" />{formatMinutes(course.total_minutes)}</span>
            </span>
            <span className="flex flex-col items-end">
              <PriceTag paise={course.price_paise} />
              {course.cohort_price_paise != null && <span className="text-xs text-muted-foreground">self-paced</span>}
            </span>
          </div>
        )}
      </div>
    </Link>
  );
}
