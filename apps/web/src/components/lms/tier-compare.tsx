import Link from "next/link";
import { ArrowDown, ArrowRight, CalendarClock, Check, Minus, Plus, Timer, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PriceTag } from "@/components/lms/course-card";
import { InfoTip } from "@/components/ui/tooltip";
import { PRICE_TERMS } from "@/lib/lms/price-terms";
import { cn } from "@/lib/utils";
import { cohortOnlyFeatures, tierFeatures, type CourseOffer, type TierFeature } from "@/lib/lms/tiers";

export type TierKey = "self_paced" | "cohort";
export const TIERS_ANCHOR = "ways-to-learn";

/** Compact price block for the sticky enrol card: both tiers at a glance, with a jump to the full comparison. */
export function TierSummary({ offer }: { offer: CourseOffer }) {
  if (!offer.cohort) {
    return (
      <div className="flex flex-col gap-1">
        <div className="text-2xl"><PriceTag paise={offer.selfPaced.pricePaise} explain /></div>
        <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Timer className="size-3.5" aria-hidden /> Self-paced: start any time, learn at your own speed
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Two ways to learn</p>
      <dl className="divide-y divide-border overflow-hidden rounded-lg border border-border text-sm">
        <div className="flex items-center justify-between gap-3 p-3">
          <dt className="inline-flex items-center gap-2 font-medium"><Timer className="size-4 text-muted-foreground" aria-hidden />Self-paced<InfoTip label="the self-paced price" content={PRICE_TERMS.selfPaced} /></dt>
          <dd><PriceTag paise={offer.selfPaced.pricePaise} explain /></dd>
        </div>
        <div className="flex items-center justify-between gap-3 bg-primary/5 p-3">
          <dt className="flex flex-col">
            <span className="inline-flex items-center gap-2 font-medium"><Users className="size-4 text-primary" aria-hidden />Live cohort<InfoTip label="the cohort price" content={PRICE_TERMS.cohort} /></span>
            {offer.cohort.startLabel && <span className="ml-6 text-xs text-muted-foreground">{offer.cohort.startLabel}</span>}
          </dt>
          <dd><PriceTag paise={offer.cohort.pricePaise} explain /></dd>
        </div>
      </dl>
      <a href={`#${TIERS_ANCHOR}`} className="inline-flex w-fit items-center gap-1 rounded text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Compare what each includes <ArrowDown className="size-3.5" aria-hidden />
      </a>
    </div>
  );
}

function FeatureRow({ feature, tier, highlightCohortOnly }: { feature: TierFeature; tier: TierKey; highlightCohortOnly?: boolean }) {
  const value = tier === "cohort" ? feature.cohort : feature.selfPaced;
  if (typeof value === "string") {
    return (
      <li className="flex gap-2.5 text-sm">
        <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span><span className="sr-only">{feature.label}: </span><span className="font-medium">{value}</span></span>
      </li>
    );
  }
  const cohortOnly = highlightCohortOnly && feature.selfPaced === false && feature.cohort === true;
  return (
    <li className={cn("flex gap-2.5 text-sm", !value && "text-muted-foreground")}>
      {value
        ? <Check className={cn("mt-0.5 size-4 shrink-0", cohortOnly ? "text-primary" : "text-success")} aria-hidden />
        : <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" aria-hidden />}
      <span className={cn(cohortOnly && "font-medium")}>
        {feature.label}
        <span className="sr-only">{value ? " (included)" : " (not included)"}</span>
        {cohortOnly && <Badge className="ml-2 align-middle">Cohort only</Badge>}
      </span>
    </li>
  );
}

function TierCard({ children, featured, current, className }: { children: React.ReactNode; featured?: boolean; current?: boolean; className?: string }) {
  return (
    <article className={cn(
      "relative flex flex-col gap-5 rounded-2xl border bg-card p-6",
      featured ? "border-primary/50 bg-gradient-to-b from-primary/[0.07] to-card shadow-lg shadow-primary/10 ring-1 ring-primary/20" : "border-border",
      className,
    )}>
      {current && <Badge variant="outline" className="absolute right-4 top-4 bg-background">Your plan</Badge>}
      {children}
    </article>
  );
}

function TierHead({ icon: Icon, eyebrow, title, featured }: { icon: typeof Timer; eyebrow: string; title: string; featured?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", featured ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div>
        <p className={cn("text-xs font-semibold uppercase tracking-wide", featured ? "text-primary" : "text-muted-foreground")}>{eyebrow}</p>
        <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      </div>
    </div>
  );
}

/**
 * "Two ways to learn": self-paced and live cohort side by side, with the same rows in the same order so the
 * difference reads at a glance. When the course sells no cohort, the second card says so and lists what a
 * cohort would add, so the self-paced card is never mistaken for live teaching.
 */
export function TierCompare({ offer, ctas, enrolledTier, cohortCourses = [] }: {
  offer: CourseOffer;
  ctas: { selfPaced: React.ReactNode; cohort: React.ReactNode };
  enrolledTier: TierKey | null;
  /** Other courses that sell a live cohort, mentioned on a free course. */
  cohortCourses?: { slug: string; title: string }[];
}) {
  const features = tierFeatures(offer);
  const selfPacedFeatures = offer.cohort ? features : features.filter((f) => f.selfPaced !== false);
  const free = offer.selfPaced.free;

  return (
    <section id={TIERS_ANCHOR} aria-labelledby={`${TIERS_ANCHOR}-title`} className="scroll-mt-24">
      <div className="mb-5">
        <h2 id={`${TIERS_ANCHOR}-title`} className="text-lg font-semibold tracking-tight">
          {offer.cohort ? "Two ways to take this course" : free ? "Free and self-paced" : "How you take this course"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {offer.cohort
            ? "Both include every lesson, lab and the certificate. The live cohort adds live teaching: cohort-only classes and 1:1 time with the instructor."
            : free
              ? "Every lesson is open to you at no cost. Learn on your own schedule."
              : "This course is self-paced: you work through the lessons on your own schedule."}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <TierCard current={enrolledTier === "self_paced"}>
          <TierHead icon={Timer} eyebrow={free ? "Free · self-paced" : "Self-paced"} title="Learn on your own schedule" />
          <div className="text-2xl"><PriceTag paise={offer.selfPaced.pricePaise} explain /></div>
          <ul className="flex flex-1 flex-col gap-2.5">
            {selfPacedFeatures.map((f) => <FeatureRow key={f.label} feature={f} tier="self_paced" />)}
          </ul>
          {ctas.selfPaced && <div className="flex flex-col gap-2">{ctas.selfPaced}</div>}
        </TierCard>

        {offer.cohort ? (
          <TierCard featured current={enrolledTier === "cohort"}>
            <TierHead icon={Users} eyebrow="Live cohort" title="Learn live with the instructor" featured />
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1 text-2xl"><PriceTag paise={offer.cohort.pricePaise} explain /><InfoTip label="the cohort price" content={PRICE_TERMS.cohort} /></div>
              {(offer.cohort.startLabel || offer.cohort.seatsLabel) && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {offer.cohort.startLabel && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-background px-2.5 py-1 font-medium ring-1 ring-border">
                      <CalendarClock className="size-3.5 text-primary" aria-hidden />{offer.cohort.startLabel}
                    </span>
                  )}
                  {offer.cohort.seatsLabel && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-background px-2.5 py-1 font-medium ring-1 ring-border">
                      <Users className="size-3.5 text-primary" aria-hidden />Limited to {offer.cohort.seatsLabel}
                    </span>
                  )}
                </div>
              )}
              {offer.cohort.details && <p className="whitespace-pre-line text-sm text-muted-foreground">{offer.cohort.details}</p>}
            </div>
            <ul className="flex flex-1 flex-col gap-2.5">
              {features.map((f) => <FeatureRow key={f.label} feature={f} tier="cohort" highlightCohortOnly />)}
            </ul>
            {ctas.cohort && <div className="flex flex-col gap-2">{ctas.cohort}</div>}
          </TierCard>
        ) : free ? (
          <aside className="flex flex-col gap-4 rounded-2xl border border-dashed border-border p-6">
            <TierHead icon={Users} eyebrow="Want live teaching?" title="That comes with a live cohort" />
            <p className="text-sm text-muted-foreground">This free course has no live cohort. A live cohort adds:</p>
            <ul className="flex flex-col gap-2.5">
              {cohortOnlyFeatures(offer).map((l) => (
                <li key={l} className="flex gap-2.5 text-sm"><Plus className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />{l}</li>
              ))}
            </ul>
            {cohortCourses.length > 0 ? (
              <div className="mt-auto flex flex-col gap-2 text-sm">
                <p className="font-medium">Courses with a live cohort open</p>
                {cohortCourses.map((c) => (
                  <Link key={c.slug} href={`/courses/${c.slug}#${TIERS_ANCHOR}`} className="inline-flex w-fit items-center gap-1 text-primary hover:underline">
                    {c.title} <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-auto text-sm text-muted-foreground">No live cohort is open on any course right now.</p>
            )}
          </aside>
        ) : (
          <aside className="flex flex-col gap-4 rounded-2xl border border-dashed border-border p-6">
            <TierHead icon={Users} eyebrow="Live cohort" title="Not open for this course right now" />
            <p className="text-sm text-muted-foreground">
              A live cohort is a paid option that runs on a fixed start date. When one opens, it will be listed here with its price and seats. It adds:
            </p>
            <ul className="flex flex-col gap-2.5">
              {cohortOnlyFeatures(offer).map((l) => (
                <li key={l} className="flex gap-2.5 text-sm text-muted-foreground"><Plus className="mt-0.5 size-4 shrink-0" aria-hidden />{l}</li>
              ))}
            </ul>
            <Link href="/contact" className="mt-auto inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">
              Ask about the next cohort <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </aside>
        )}
      </div>
    </section>
  );
}
