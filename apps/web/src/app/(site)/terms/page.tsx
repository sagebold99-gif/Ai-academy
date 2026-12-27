import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { ContactLine, LegalPage } from "@/components/legal/legal-page";
import { legalDetails } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "The terms for using Ship AI Academy and buying its courses.",
  alternates: { canonical: "/terms" },
};

/** Read at request time, so the business details in Vercel's settings show without a rebuild. */
async function TermsContent() {
  await connection();
  const d = legalDetails();
  return (
    <LegalPage
      title="Terms of use"
      intro={<p>These terms apply when you use Ship AI Academy or buy a course from it. Ship AI Academy is run by {d.name}{d.address ? `, ${d.address}` : ""}. By creating an account or paying for a course, you agree to them.</p>}
    >
      <section>
        <h2>Your account</h2>
        <p>You sign in with your email address or a supported social account. Keep access to that email safe, because anyone who can read it can sign in as you. One account is for one person; please don&apos;t share it.</p>
        <p>Give us your real name, because it appears on your certificates. If you buy as a business, add your GSTIN and state on your profile so your invoice is correct.</p>
      </section>

      <section>
        <h2>Courses and access</h2>
        <p>Each course page lists what it includes: lessons, live sessions where offered, assignments, exams and a certificate. Free courses are open to every signed-in learner. A paid course opens for you as soon as your payment is confirmed.</p>
        <p>Your access to a paid course lasts for as long as Ship AI Academy offers that course. If we ever retire a course you paid for, we&apos;ll give you at least 60 days&apos; notice so you can finish it.</p>
      </section>

      <section>
        <h2>Prices and payment</h2>
        <p>Prices are in Indian rupees. GST is added at checkout where it applies and is shown on your invoice. Online payments are handled by our payment partner (Cashfree Payments); we never see or store your card or bank details. You can download your invoice from your dashboard.</p>
        <p>Refunds and cancellations are covered by our <Link href="/refunds">refund policy</Link>.</p>
      </section>

      <section>
        <h2>Exams and certificates</h2>
        <p>Exams must be your own work. A certificate shows your name, the course and your score, and anyone with its code can check it on the <Link href="/certificates">verify page</Link>. We may cancel a certificate earned by cheating, and we&apos;ll tell you why.</p>
      </section>

      <section>
        <h2>Fair use</h2>
        <ul>
          <li>Don&apos;t copy, resell, record or share course videos and materials outside your own learning.</li>
          <li>Don&apos;t try to break into, overload or scrape the site, or get around a payment.</li>
          <li>Be respectful in live sessions, help requests and any shared spaces.</li>
        </ul>
        <p>If someone breaks these rules, we may suspend their account. Before we do that for anything other than a security problem, we&apos;ll contact them first.</p>
      </section>

      <section>
        <h2>The AI tutor</h2>
        <p>Some courses offer an AI tutor that answers questions about the lessons. Its answers can be wrong, so check anything important against the course material or ask an instructor.</p>
      </section>

      <section>
        <h2>Referrals</h2>
        <p>If you join the referral programme, commissions are tracked in your dashboard and paid only after the academy approves them. Tax may be deducted as the law requires.</p>
      </section>

      <section>
        <h2>Course content and ownership</h2>
        <p>Course videos, text, code samples and exams belong to Ship AI Academy or its instructors. You can use code samples in your own projects. Your assignment submissions stay yours.</p>
      </section>

      <section>
        <h2>Limits of our responsibility</h2>
        <p>We work hard to keep the site running and the courses accurate, but we can&apos;t promise the site will never be down or that a course will get you a particular job or result. As far as the law allows, our total responsibility to you for any claim is limited to the amount you paid for the course concerned.</p>
      </section>

      <section>
        <h2>Changes to these terms</h2>
        <p>If we change these terms in a way that affects you, we&apos;ll update the date above and tell signed-in learners before the change applies. The terms that applied when you bought a course still govern that purchase.</p>
      </section>

      <section>
        <h2>Law and disputes</h2>
        <p>These terms are governed by the laws of India, and disputes go to {d.jurisdiction}. Please contact us first, {<ContactLine email={d.email} phone={d.phone} />}, and we&apos;ll try to sort it out with you.</p>
      </section>
    </LegalPage>
  );
}

export default function TermsPage() {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-3xl px-4 py-10 text-muted-foreground sm:px-6">Loading…</div>}>
      <TermsContent />
    </Suspense>
  );
}
