import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { CertificateDocument } from "@/components/lms/certificate-document";
import { CertificateShareActions } from "@/components/lms/certificate-share-actions";
import { getSessionUser } from "@/lib/auth/dal";
import { canDrawCertificatePdf } from "@/lib/lms/certificate-pdf";
import { verifyCertificate } from "@/lib/lms/certificates";
import {
  certificateDisplayUrl,
  certificateUrl,
  linkedInAddToProfileUrl,
  linkedInShareUrl,
} from "@/lib/lms/certificate-share";
import { legalDetails } from "@/lib/legal";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

const DATE = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

export async function generateMetadata({ params }: PageProps<"/certificates/[code]">): Promise<Metadata> {
  const cert = await verifyCertificate(decodeURIComponent((await params).code));
  const robots = { index: false, follow: false };
  if (!cert || cert.revoked) return { title: "Certificate", robots };
  const title = `${cert.recipient_name} · ${cert.course_title}`;
  const description = `Certificate of completion issued by AI Academy on ${DATE.format(new Date(cert.issued_at))}. Certificate ID ${cert.code}.`;
  return {
    title,
    description,
    robots,
    openGraph: { title, description, type: "website", url: certificateUrl(publicEnv.NEXT_PUBLIC_SITE_URL, cert.code) },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** True when the signed-in learner holds this certificate; only they get the LinkedIn buttons. */
async function isOwner(code: string): Promise<boolean> {
  const user = await getSessionUser();
  if (!user) return false;
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_certificates");
  return (data ?? []).some((c) => c.code === code);
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

async function Certificate({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const cert = await verifyCertificate(decodeURIComponent(code));
  if (!cert) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-10 text-center">
        <XCircle className="size-10 text-destructive" />
        <h1 className="text-xl font-semibold">We couldn&apos;t find that certificate</h1>
        <p className="text-sm text-muted-foreground">Check the code and try again. Codes look like AIA-XXXX-XXXX-XXXX.</p>
        <Link href="/certificates" className="text-sm underline">Check another code</Link>
      </div>
    );
  }
  const url = certificateUrl(publicEnv.NEXT_PUBLIC_SITE_URL, cert.code);
  const [owner, hasPdf] = cert.revoked ? [false, false] : await Promise.all([isOwner(cert.code), canDrawCertificatePdf(cert)]);
  return (
    <div className="flex flex-col gap-5">
      {cert.revoked ? (
        <p className="flex items-start gap-2 rounded-lg bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive print:hidden">
          <XCircle className="mt-0.5 size-4 shrink-0" />
          This certificate was revoked{cert.revoked_at ? ` on ${DATE.format(new Date(cert.revoked_at))}` : ""} and is no longer valid.
        </p>
      ) : (
        <p className="flex items-start gap-2 rounded-lg bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200 print:hidden">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          Verified. AI Academy issued this certificate to {cert.recipient_name}, and it is valid.
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] print:block">
        <CertificateDocument cert={cert} verifyUrl={url} verifyDisplay={certificateDisplayUrl(url)} legalName={legalDetails().name} />

        <aside className="flex flex-col gap-4 print:hidden">
          {!cert.revoked && (
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
              <h2 className="text-base font-semibold">{owner ? "Your certificate" : "Download or share"}</h2>
              <CertificateShareActions
                url={url}
                pdfUrl={hasPdf ? `/certificates/${encodeURIComponent(cert.code)}/pdf` : undefined}
                linkedIn={
                  owner
                    ? {
                        addToProfileUrl: linkedInAddToProfileUrl({ courseTitle: cert.course_title, issuedAt: cert.issued_at, code: cert.code, url }),
                        shareUrl: linkedInShareUrl(url),
                      }
                    : undefined
                }
              />
            </section>
          )}
          <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-3 text-base font-semibold">Certificate details</h2>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <Detail label="Learner">{cert.recipient_name}</Detail>
              <Detail label="Course">
                {cert.course_slug ? (
                  <Link href={`/courses/${cert.course_slug}`} className="underline-offset-4 hover:underline">{cert.course_title}</Link>
                ) : (
                  cert.course_title
                )}
              </Detail>
              {cert.instructor_name && <Detail label="Instructor">{cert.instructor_name}</Detail>}
              <Detail label="Issued">{DATE.format(new Date(cert.issued_at))}</Detail>
              <Detail label="Final score">{cert.score_pct}%</Detail>
              <Detail label="Certificate ID">
                <span className="font-mono text-xs">{cert.code}</span>
              </Detail>
              <Detail label="Status">
                {cert.revoked ? (
                  <span className="font-medium text-destructive">Revoked</span>
                ) : (
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">Valid</span>
                )}
              </Detail>
            </dl>
          </section>
          <Link href="/certificates" className="text-sm text-muted-foreground underline-offset-4 hover:underline">Check another certificate</Link>
        </aside>
      </div>
    </div>
  );
}

export default function CertificatePage({ params }: PageProps<"/certificates/[code]">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10 print:max-w-none print:p-0">
      {/* One A4 landscape sheet when printed or saved as PDF. Only this page renders this rule. */}
      <style>{"@page { size: A4 landscape; margin: 0; }"}</style>
      <Suspense
        fallback={
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <Skeleton className="aspect-[1123/794] w-full rounded-md" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        }
      >
        <Certificate params={params} />
      </Suspense>
    </div>
  );
}
