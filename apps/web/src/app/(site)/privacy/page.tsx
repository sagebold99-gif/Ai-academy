import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ContactLine, LegalPage } from "@/components/legal/legal-page";
import { legalDetails } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What personal data Ship AI Academy collects, why, who it is shared with, and your rights.",
  alternates: { canonical: "/privacy" },
};

/** Read at request time, so the business details in Vercel's settings show without a rebuild. */
async function PrivacyContent() {
  await connection();
  const d = legalDetails();
  return (
    <LegalPage
      title="Privacy policy"
      intro={<p>This policy explains what personal data {d.name} collects when you use Ship AI Academy, why, who it&apos;s shared with, and the choices you have. We follow India&apos;s Digital Personal Data Protection Act, 2023.</p>}
    >
      <section>
        <h2>What we collect</h2>
        <ul>
          <li><strong>Account details:</strong> your name, email address and, if you add them, your mobile number, state, GSTIN, photo, headline and bio.</li>
          <li><strong>Learning records:</strong> which lessons you&apos;ve completed, quiz and exam answers and scores, assignments, certificates and help requests.</li>
          <li><strong>Orders:</strong> what you bought, the price, GST, coupons and invoices. Card, UPI and bank details go straight to our payment partner; we never see or store them.</li>
          <li><strong>Soft-skills check,</strong> if you take it: that you agreed and when, your answers and your points. We ask for your agreement each time. We use them only to put your practice in order. Only you can see them; our staff see totals, and only for groups of 10 or more. They never go to an AI model or an employer.</li>
          <li><strong>Coding profile,</strong> if you fill it in: your usernames on coding sites, certificate links, the practice problems you tick, and your public totals on Codeforces and Codewars. Only you can see them, and they never count toward a course or certificate.</li>
          <li><strong>Coding tests,</strong> if you take one: the code you hand in, when, and how many tests it passed. We run it once in a temporary, closed-off computer at Vercel that is deleted straight after.</li>
          <li><strong>Questions to the AI tutor</strong>, if you use it.</li>
          <li><strong>Referrals:</strong> referral codes used and commissions, if you join the programme.</li>
          <li><strong>Basic technical data:</strong> sign-in cookies that keep you signed in, and server logs (such as IP address and time of a request) used for security.</li>
        </ul>
        <p>We don&apos;t use advertising or tracking cookies, and we don&apos;t sell your data.</p>
      </section>

      <section>
        <h2>Why we use it</h2>
        <ul>
          <li>To run your account and give you the courses you signed up for or bought.</li>
          <li>To take payments, issue GST invoices and keep the records the law asks for.</li>
          <li>To issue certificates and let others verify them.</li>
          <li>To answer your questions and help requests, and send emails about your account, orders and courses.</li>
          <li>To keep the site secure and fix problems.</li>
        </ul>
      </section>

      <section>
        <h2>What others can see</h2>
        <p>A certificate shows your name, the course and your score to anyone who has its code. Leaderboards, where a course has one, show your name and score to other learners. Nothing else about you is public.</p>
      </section>

      <section>
        <h2>Who we share it with</h2>
        <p>We share only what each service needs to do its job for us:</p>
        <ul>
          <li><strong>Supabase</strong> stores our database, and <strong>Vercel</strong> runs the website.</li>
          <li><strong>Cashfree Payments</strong> (and Razorpay, if we use it) process payments. They receive your name, email, mobile number and the amount.</li>
          <li><strong>Google (Gmail)</strong> sends our emails.</li>
          <li><strong>Cloudflare</strong> and the AI model providers it routes to answer AI tutor questions. Your question and the lesson it&apos;s about are sent; your name and email are not.</li>
          <li><strong>Codeforces</strong> and <strong>Codewars</strong> receive the username you saved for them, when we read your public totals there. Nothing else about you is sent.</li>
        </ul>
        <p>Some of these services store data outside India. We also share data when the law requires it, for example with tax authorities.</p>
      </section>

      <section>
        <h2>How long we keep it</h2>
        <p>We keep your account and learning records while your account is open. Invoices and payment records are kept for 8 years, as Indian tax law requires. When you ask us to close your account, we delete or anonymise the rest within 90 days, except certificates, which stay verifiable unless you ask us to cancel them.</p>
        <p>Soft-skills check answers are deleted 12 months after you finish the check, or as soon as you delete them on the practice page. Copies in our backups go within 30 days after that.</p>
      </section>

      <section>
        <h2>Your rights</h2>
        <p>You can see and correct most of your details on your profile page. You can also ask us to give you a copy of your data, correct it, delete it, or stop using it for anything that isn&apos;t needed to run your account. To do any of these, contact us <ContactLine email={d.email} phone={d.phone} />. If you&apos;re not happy with our answer, you can complain to the Data Protection Board of India.</p>
      </section>

      <section>
        <h2>Children</h2>
        <p>Ship AI Academy is for adults. If you&apos;re under 18, please don&apos;t create an account without a parent or guardian&apos;s consent.</p>
      </section>

      <section>
        <h2>Changes</h2>
        <p>If we change this policy, we&apos;ll update the date above, and for important changes we&apos;ll tell signed-in learners first.</p>
      </section>
    </LegalPage>
  );
}

export default function PrivacyPage() {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-3xl px-4 py-10 text-muted-foreground sm:px-6">Loading…</div>}>
      <PrivacyContent />
    </Suspense>
  );
}
