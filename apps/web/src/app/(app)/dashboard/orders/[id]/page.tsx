import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ArrowRight, FileText } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { ORDER_STATUS, documentHref, statusKey, type Order } from "@/lib/lms/billing";
import { activePaymentProvider } from "@/lib/payments/provider";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils";
import { cancelOrder } from "../../../checkout/actions";
import { PayButton } from "../../../checkout/pay-button";
import { PriceBreakdown } from "../../../checkout/price-breakdown";

export const metadata: Metadata = { title: "Order", robots: { index: false } };

export default async function OrderPage({ params }: PageProps<"/dashboard/orders/[id]">) {
  const { id } = await params;
  await requireUser(`/dashboard/orders/${id}`);
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_order", { _order_id: id });
  const o = data as unknown as Order | null;
  if (!o) notFound();
  const key = statusKey(o);
  const st = ORDER_STATUS[key];
  const provider = activePaymentProvider();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <p className="text-sm text-muted-foreground"><Link href="/dashboard/orders" className="hover:underline">← Orders and invoices</Link></p>
        <h1 className="text-2xl font-semibold tracking-tight">{o.course_title}</h1>
        <p className="text-sm text-muted-foreground">Order <span className="font-mono">{o.id.slice(0, 8).toUpperCase()}</span> · placed <LocalTime iso={o.created_at} /></p>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Summary</CardTitle>
            <CardDescription>{o.buyer_name} · {o.buyer_email}</CardDescription>
          </div>
          <Badge variant={st.variant}>{st.label}</Badge>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <PriceBreakdown q={o} />

          {key === "created" && (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4 text-sm">
              <p>
                This price is held until <LocalTime iso={o.expires_at} className="font-medium" />.
              </p>
              <p className="text-muted-foreground">
                {provider
                  ? `Pay with ${provider.label} to get access straight away.${provider.testMode ? " Test mode: no real money moves." : ""}`
                  : <>Online payment isn&apos;t switched on yet. Quote order number <span className="font-mono text-foreground">{o.id.slice(0, 8).toUpperCase()}</span> if you pay the academy directly by UPI or bank transfer; you get access as soon as the team records it.</>}
              </p>
              {provider && <PayButton orderId={o.id} label={`Pay ${formatINR(o.total_paise)}`} />}
              <ActionButton action={cancelOrder} fields={{ orderId: o.id }} variant="outline" size="sm" className="w-fit" pendingText="Cancelling…">Cancel order</ActionButton>
            </div>
          )}
          {(key === "expired" || key === "cancelled") && o.course_slug && (
            <Link href={`/checkout/${o.course_slug}`} className={buttonVariants({ variant: "outline", className: "w-fit" })}>Start a new order</Link>
          )}
          {key === "paid" && (
            <div className="flex flex-wrap gap-2">
              {o.course_slug && <Link href={`/learn/${o.course_slug}`} className={buttonVariants()}>Go to the course <ArrowRight /></Link>}
              {o.invoice_number && <Link href={documentHref(o.invoice_number)} className={buttonVariants({ variant: "outline" })}><FileText /> Invoice {o.invoice_number}</Link>}
            </div>
          )}
          {key === "refunded" && (
            <div className="flex flex-col gap-2 text-sm">
              <p>Refunded {o.refunded_at && <LocalTime iso={o.refunded_at} />}{o.refund_reason ? `: ${o.refund_reason}` : ""}</p>
              <div className="flex flex-wrap gap-2">
                {o.invoice_number && <Link href={documentHref(o.invoice_number)} className={buttonVariants({ variant: "outline", size: "sm" })}>Invoice {o.invoice_number}</Link>}
                {o.credit_note_number && <Link href={documentHref(o.credit_note_number)} className={buttonVariants({ variant: "outline", size: "sm" })}>Credit note {o.credit_note_number}</Link>}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
