import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, Info } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/dal";
import { getCourse } from "@/lib/lms/catalog";
import { getCourseProgress } from "@/lib/lms/learner";
import type { Quote } from "@/lib/lms/billing";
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
  const rawCoupon = typeof sp.coupon === "string" ? sp.coupon : "";
  const parsedCoupon = rawCoupon.trim() ? couponCode.safeParse(rawCoupon) : null;
  let couponError: string | null = parsedCoupon && !parsedCoupon.success ? "That coupon code is not valid" : null;
  let quote: Quote | null = null;
  if (parsedCoupon?.success) {
    const { data, error } = await supabase.rpc("quote_order", { _course_id: course.id, _coupon_code: parsedCoupon.data });
    if (error) couponError = dbErrorMessage(error);
    else quote = data as unknown as Quote;
  }
  if (!quote) {
    const { data, error } = await supabase.rpc("quote_order", { _course_id: course.id });
    if (error) throw new Error(dbErrorMessage(error));
    quote = data as unknown as Quote;
  }
  const provider = activePaymentProvider();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <p className="text-sm text-muted-foreground"><Link href={`/courses/${slug}`} className="hover:underline">← {course.title}</Link></p>
        <h1 className="text-2xl font-semibold tracking-tight">Checkout</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{course.title}</CardTitle>
          <CardDescription>Lifetime access to every lesson, exam and certificate in this course.</CardDescription>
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
            <Label htmlFor="coupon">Coupon code</Label>
            <div className="flex gap-2">
              <Input id="coupon" name="coupon" defaultValue={rawCoupon} placeholder="Optional" maxLength={32} autoComplete="off" className="max-w-60 uppercase" />
              <Button type="submit" variant="outline">Apply</Button>
              {quote.coupon_code && <Link href={`/checkout/${slug}`} className={buttonVariants({ variant: "ghost" })}>Remove</Link>}
            </div>
            {couponError && <p role="alert" className="text-sm text-destructive">{couponError}</p>}
          </form>

          <ActionButton action={placeOrder} fields={{ courseId: course.id, courseSlug: slug, coupon: quote.coupon_code ?? "" }}
            size="lg" buttonClassName="w-full sm:w-auto" pendingText="Placing order…">
            {quote.total_paise === 0 ? "Get the course" : "Place order"} <ArrowRight />
          </ActionButton>
          {quote.total_paise > 0 && (
            <p className="text-xs text-muted-foreground">
              {provider
                ? `You'll pay securely with ${provider.label} on the next step.`
                : "Online payment isn't switched on yet. Placing the order gives you an order number and holds this price; the academy team can confirm a direct UPI or bank payment against it, and you get access and a GST invoice as soon as they do."}
              {" "}Buying a course means you accept the <Link href="/terms" className="underline">terms of use</Link> and the{" "}
              <Link href="/refunds" className="underline">refund policy</Link>.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
