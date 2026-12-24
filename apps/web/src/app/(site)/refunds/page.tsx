import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ContactLine, LegalPage } from "@/components/legal/legal-page";
import { legalDetails } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Refund and cancellation policy",
  description: "When you can get a refund for an AI Academy course, how to ask, and how course access is delivered.",
  alternates: { canonical: "/refunds" },
};

/** Read at request time, so the business details in Vercel's settings show without a rebuild. */
async function RefundsContent() {
  await connection();
  const d = legalDetails();
  return (
    <LegalPage title="Refund and cancellation policy" intro={<p>This page explains how paid courses are delivered, when you can cancel, and how refunds work.</p>}>
      <section>
        <h2>Delivery</h2>
        <p>Courses are delivered online. Nothing is shipped. Your course opens in your dashboard as soon as your payment is confirmed, usually within a few minutes. If it hasn&apos;t opened within 24 hours of a successful payment, contact us and we&apos;ll sort it out.</p>
      </section>

      <section>
        <h2>Cancelling an order before you pay</h2>
        <p>An order holds its price for a short time. You can cancel it from your order page at any time before paying, and it costs nothing.</p>
      </section>

      <section>
        <h2>Refunds after you pay</h2>
        <p>You can ask for a full refund within 7 days of paying, as long as both of these are true:</p>
        <ul>
          <li>you have completed less than 20% of the course&apos;s lessons, and</li>
          <li>you have not taken the course&apos;s final exam or received its certificate.</li>
        </ul>
        <p>After that, payments aren&apos;t refundable, except where the law requires it or where we couldn&apos;t deliver the course as described.</p>
        <p>If you paid twice for the same order by mistake, we refund the extra payment in full, whenever you tell us.</p>
      </section>

      <section>
        <h2>How to ask</h2>
        <p>Contact us <ContactLine email={d.email} phone={d.phone} />, with your order number (shown on your order page). We reply within 2 working days.</p>
      </section>

      <section>
        <h2>How refunds are paid</h2>
        <p>Approved refunds go back to the method you paid with, through our payment partner. Banks usually take 5 to 7 working days to show it. When a refund is made, your access to that course ends and we issue a credit note against your invoice.</p>
      </section>
    </LegalPage>
  );
}

export default function RefundsPage() {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-3xl px-4 py-10 text-muted-foreground sm:px-6">Loading…</div>}>
      <RefundsContent />
    </Suspense>
  );
}
