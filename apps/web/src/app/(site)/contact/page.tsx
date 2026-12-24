import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/legal-page";
import { legalDetails } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Contact us",
  description: "How to reach AI Academy about courses, payments, refunds or your account.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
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

      {d.grievanceOfficer && (
        <section>
          <h2>Grievance officer</h2>
          <p>For complaints about our service or about how we handle your personal data, write to our grievance officer, {d.grievanceOfficer}{d.email ? <>, at <a href={`mailto:${d.email}`}>{d.email}</a></> : null}. We acknowledge complaints within 48 hours and aim to resolve them within 30 days.</p>
        </section>
      )}
    </LegalPage>
  );
}
