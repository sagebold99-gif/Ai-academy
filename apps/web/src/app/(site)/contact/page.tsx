import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { LegalPage } from "@/components/legal/legal-page";
import { legalDetails } from "@/lib/legal";
import { SOCIAL_LINKS } from "@/lib/social";

export const metadata: Metadata = {
  title: "Contact us",
  description: "How to reach Ship AI Academy about courses, payments, refunds or your account.",
  alternates: { canonical: "/contact" },
};

/** Read at request time, so the business details in Vercel's settings show without a rebuild. */
async function ContactContent() {
  await connection();
  const d = legalDetails();
  return (
    <LegalPage title="Contact us" intro={<p>Questions about a course, a payment, a refund or your account? Here&apos;s how to reach us.</p>}>
      <section>
        <h2>{d.name}</h2>
        <ul>
          {d.email && <li>Email: <a href={`mailto:${d.email}`}>{d.email}</a></li>}
          {d.phone && <li>Phone: <a href={`tel:${d.phone.replace(/[^+0-9]/g, "")}`}>{d.phone}</a></li>}
          {d.address && <li>Address: {d.address}</li>}
          <li>Signed-in learners can also use the <Link href="/dashboard/help">Help page</Link> in their dashboard.</li>
        </ul>
        <p>We reply within 2 working days. For a payment or refund, include your order number from your order page.</p>
      </section>

      <section>
        <h2>Follow us</h2>
        <ul>
          {SOCIAL_LINKS.map((s) => (
            <li key={s.url}>{s.name}: <a href={s.url} target="_blank" rel="noopener noreferrer">{s.handle}</a></li>
          ))}
        </ul>
      </section>

      {d.grievanceOfficer && (
        <section>
          <h2>Grievance officer</h2>
          <p>For complaints about our service or about how we handle your personal data, write to our grievance officer, {d.grievanceOfficer}{d.email ? <>, at <a href={`mailto:${d.email}`}>{d.email}</a></> : null}. We acknowledge complaints within 48 hours and aim to resolve them within 30 days.</p>
        </section>
      )}
    </LegalPage>
  );
}

export default function ContactPage() {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-3xl px-4 py-10 text-muted-foreground sm:px-6">Loading…</div>}>
      <ContactContent />
    </Suspense>
  );
}
