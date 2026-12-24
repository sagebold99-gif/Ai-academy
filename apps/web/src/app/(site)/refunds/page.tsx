import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ContactLine, LegalPage } from "@/components/legal/legal-page";
import { legalDetails } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Refund and cancellation policy",
  description: "Course fees are non-refundable. How courses are delivered, and what we do about duplicate or wrong charges.",
  alternates: { canonical: "/refunds" },
};

/** Read at request time, so the business details in Vercel's settings show without a rebuild. */
async function RefundsContent() {
  await connection();
  const d = legalDetails();
  return (
    <LegalPage title="Refund and cancellation policy" intro={<p>This page explains how paid courses are delivered, when you can cancel, and what happens if you were charged by mistake.</p>}>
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
        <p>Course fees are non-refundable. Please read the course page and try any free preview lessons before you buy.</p>
        <p>We still return money in these cases:</p>
        <ul>
          <li>you were charged twice for the same order, or charged the wrong amount: we return the extra payment in full,</li>
          <li>you were charged but we couldn&apos;t give you access to the course, or</li>
          <li>the law requires a refund.</li>
        </ul>
      </section>

      <section>
        <h2>How to report a wrong charge</h2>
        <p>Contact us <ContactLine email={d.email} phone={d.phone} />, with your order number (shown on your order page). We reply within 2 working days.</p>
      </section>

      <section>
        <h2>How money is returned</h2>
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
