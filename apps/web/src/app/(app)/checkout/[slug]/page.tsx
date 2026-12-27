import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, CheckCircle2, Info } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { CourseViewNote } from "@/components/suggest/course-view-note";
import { TrackOnMount } from "@/components/track-on-mount";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/dal";
import { offerAppliedLine } from "@/lib/campaign-format";
import { getActiveCampaign, trackCampaign } from "@/lib/campaigns";
import { getCourse } from "@/lib/lms/catalog";
import { getCourseProgress } from "@/lib/lms/learner";
import type { Quote } from "@/lib/lms/billing";
import { isTestCourse } from "@/lib/lms/format";
import { dbErrorMessage } from "@/lib/action";
import { activePaymentProvider } from "@/lib/payments/provider";
import { createClient } from "@/lib/supabase/server";
import { couponCode } from "@/lib/validation/billing";
import { placeOrder } from "../actions";
import { PriceBreakdown } from "../price-breakdown";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

export default async function Checkout({ params, searchParams }: PageProps<"/checkout/[slug]">) {
  const { slug } = await params;
  await requireUser(`/checkout/${slug}`);
  const course = await getCourse(slug);
  if (!course) notFound();
  if (course.price_paise === 0) redirect(`/courses/${slug}`);

  const prog = await getCourseProgress(course.id);
  if (prog.enrollment) {
    return (
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>You already have {course.title}</CardTitle>
          <CardDescription>There is nothing to pay.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href={`/learn/${slug}`} className={buttonVariants()}>Go to the course <ArrowRight /></Link>
        </CardContent>
      </Card>
    );
  }

  const supabase = await createClient();
  const open = await supabase.rpc("paid_checkout_open");
  if (open.error || open.data !== true) {
    return (
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>{course.title} isn&apos;t on sale yet</CardTitle>
          <CardDescription>Paid courses open for purchase soon. Nothing has been charged.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href={`/courses/${slug}`} className={buttonVariants({ variant: "outline" })}>Back to the course</Link>
        </CardContent>
      </Card>
    );
  }

  const sp = await searchParams;
  // Live cohort only when the course sells one; anything else is the self-paced tier.
  const tier = sp.tier === "cohort" && course.cohort_price_paise != null ? "cohort" : "self_paced";
  const rawCoupon = typeof sp.coupon === "string" ? sp.coupon : "";
  const parsedCoupon = rawCoupon.trim() ? couponCode.safeParse(rawCoupon) : null;
  // An occasion campaign that is on (docs/automation/campaigns.md): its code is tried without being typed, unless the
  // address carries a coupon box (even an empty one, from Apply) or ?nocoupon=1 (from Remove), so removing it sticks.
  // Null when no campaign is on or the campaigns update isn't on the database yet.
  const campaign = await getActiveCampaign();
  const optedOut = sp.nocoupon === "1" || sp.coupon !== undefined;
  let couponError: string | null = parsedCoupon && !parsedCoupon.success ? "That coupon code is not valid" : null;
  let quote: Quote | null = null;
  // The cohort tier goes through quote_order_tier (migration 20261226300000); self-paced keeps the original call.
  const fetchQuote = (coupon: string | null) => tier === "cohort"
    ? supabase.rpc("quote_order_tier", { _course_id: course.id, _coupon_code: coupon, _tier: "cohort" })
    : coupon ? supabase.rpc("quote_order", { _course_id: course.id, _coupon_code: coupon }) : supabase.rpc("quote_order", { _course_id: course.id });
  let quoteError: string | null = null;
  if (parsedCoupon?.success) {
    const { data, error } = await fetchQuote(parsedCoupon.data);
    if (error) couponError = dbErrorMessage(error);
    else quote = data as unknown as Quote;
  } else if (campaign && !optedOut) {
    // If the code can't be used here (already used by this buyer, just ended), the normal price shows and nothing is said.
    const { data, error } = await fetchQuote(campaign.code);
    if (!error && data) quote = data as unknown as Quote;
  }
  if (!quote) {
    const { data, error } = await fetchQuote(null);
    if (error) {
      if (tier !== "cohort") throw new Error(dbErrorMessage(error));
      quoteError = error.code === "55000" && error.message ? error.message : dbErrorMessage(error);
    } else quote = data as unknown as Quote;
  }
  if (!quote) {
    return (
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>The live cohort of {course.title} can&apos;t be bought right now</CardTitle>
          <CardDescription>{quoteError ?? "Please try again later."} Nothing has been charged.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Link href={`/checkout/${slug}`} className={buttonVariants()}>Buy self-paced instead</Link>
          <Link href={`/courses/${slug}`} className={buttonVariants({ variant: "outline" })}>Back to the course</Link>
        </CardContent>
      </Card>
    );
  }
  const provider = activePaymentProvider();
  const hrefWith = (query: Record<string, string>) => {
    const q = new URLSearchParams({ ...(tier === "cohort" ? { tier: "cohort" } : {}), ...query }).toString();
    return q ? `/checkout/${slug}?${q}` : `/checkout/${slug}`;
  };
  const campaignApplied = campaign !== null && quote.coupon_code?.toUpperCase() === campaign.code;
  // Counted only when the campaign's code is the one in the price shown. Never throws.
  if (campaign && campaignApplied) await trackCampaign("checkout", campaign.id, course.id);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {/* Opening the checkout is the strongest sign of interest (docs/automation/warm-learners.md, docs/marketing-tracking.md). */}
      {!isTestCourse(course) && (
        <>
          <TrackOnMount event="begin_checkout" course={slug} />
          <CourseViewNote slug={slug} checkout />
        </>
      )}
      <div>
        <p className="text-sm text-muted-foreground"><Link href={`/courses/${slug}`} className="hover:underline">← {course.title}</Link></p>
        <h1 className="text-2xl font-semibold tracking-tight">Checkout</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{quote.course_title}</CardTitle>
          <CardDescription>
            {tier === "cohort"
              ? "Lifetime access to every lesson, exam and certificate, plus the cohort's live classes and 1:1 sessions with the instructor."
              : "Lifetime access to every lesson, exam and certificate in this course."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <PriceBreakdown q={quote} />
          {!quote.buyer_state_code && (
            <p className="flex gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
              <Info className="size-4 shrink-0" />
              <span>
                Add your state on your <Link href="/profile" className="underline">profile</Link> so your invoice shows the right GST.
                A business can add its GSTIN there too.
              </span>
            </p>
          )}

          <form method="get" className="flex flex-col gap-2">
            {tier === "cohort" && <input type="hidden" name="tier" value="cohort" />}
            <Label htmlFor="coupon">Coupon code</Label>
            <div className="flex gap-2">
              <Input id="coupon" name="coupon" defaultValue={rawCoupon || (campaignApplied ? quote.coupon_code ?? "" : "")} placeholder="Optional" maxLength={32} autoComplete="off" className="max-w-60 uppercase" />
              <Button type="submit" variant="outline">Apply</Button>
              {quote.coupon_code && <Link href={hrefWith(campaign ? { nocoupon: "1" } : {})} className={buttonVariants({ variant: "ghost" })}>Remove</Link>}
            </div>
            {couponError && <p role="alert" className="text-sm text-destructive">{couponError}</p>}
            {campaign && campaignApplied && (
              <p role="status" className="flex items-center gap-2 text-sm">
                <CheckCircle2 aria-hidden className="size-4 shrink-0 text-success" />
                <span>{offerAppliedLine(campaign)}</span>
              </p>
            )}
            {campaign && sp.nocoupon === "1" && !quote.coupon_code && (
              <p className="text-xs text-muted-foreground">
                {campaign.name}: {campaign.percent}% off with code <span className="font-mono">{campaign.code}</span>.{" "}
                <Link href={hrefWith({ coupon: campaign.code })} className="underline">Use it</Link>
              </p>
            )}
          </form>

          <ActionButton action={placeOrder} fields={{ courseId: course.id, courseSlug: slug, coupon: quote.coupon_code ?? "", tier }}
            size="lg" buttonClassName="w-full sm:w-auto" pendingText="Placing order…">
            {quote.total_paise === 0 ? "Get the course" : "Place order"} <ArrowRight />
          </ActionButton>
          {quote.total_paise > 0 && (
            <p className="text-xs text-muted-foreground">
              {provider
                ? `You'll pay securely with ${provider.label} on the next step.`
                : "Online payment isn't switched on yet. Placing the order gives you an order number and holds this price; the academy team can confirm a direct UPI or bank payment against it, and you get access and a GST invoice as soon as they do."}
              {" "}Buying a course means you accept the <Link href="/terms" className="underline">terms of use</Link> and the{" "}
              <Link href="/refunds" className="underline">refund policy</Link>. Course fees are non-refundable.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
