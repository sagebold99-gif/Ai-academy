import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Award, CheckCircle2, XCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { verifyCertificate } from "@/lib/lms/certificates";
import { PrintButton } from "@/components/print-button";
import { publicEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Certificate", robots: { index: false } };

const DATE = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

async function Certificate({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const cert = await verifyCertificate(decodeURIComponent(code));
  if (!cert) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <XCircle className="size-10 text-destructive" />
        <h1 className="text-xl font-semibold">We couldn&apos;t find that certificate</h1>
        <p className="text-sm text-muted-foreground">Check the code and try again. Codes look like AIA-XXXX-XXXX-XXXX.</p>
        <Link href="/certificates" className="text-sm underline">Check another code</Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {cert.revoked ? (
          <p className="flex items-center gap-2 text-sm font-medium text-destructive"><XCircle className="size-4" /> This certificate was revoked and is no longer valid.</p>
        ) : (
          <p className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="size-4" /> Genuine certificate, issued by AI Academy.</p>
        )}
        {!cert.revoked && <PrintButton />}
      </div>
      <article className={`relative flex aspect-[1.414/1] w-full flex-col items-center justify-center gap-4 rounded-xl border-8 border-double border-primary/40 bg-card p-8 text-center shadow-sm sm:p-12 print:shadow-none ${cert.revoked ? "opacity-60" : ""}`}>
        <Award className="size-12 text-primary" />
        <p className="text-xs font-medium uppercase tracking-[0.3em] text-muted-foreground">Certificate of completion</p>
        <p className="text-sm text-muted-foreground">This certifies that</p>
        <p className="font-serif text-3xl font-semibold sm:text-4xl">{cert.recipient_name}</p>
        <p className="text-sm text-muted-foreground">has successfully completed</p>
        <p className="text-xl font-semibold sm:text-2xl">
          {cert.course_slug ? <Link href={`/courses/${cert.course_slug}`} className="hover:underline">{cert.course_title}</Link> : cert.course_title}
        </p>
        <p className="text-sm text-muted-foreground">
          with a final score of <span className="font-semibold text-foreground">{cert.score_pct}%</span>
          {cert.instructor_name ? <> · taught by {cert.instructor_name}</> : null}
        </p>
        <div className="mt-4 flex w-full flex-wrap items-end justify-between gap-4 text-left text-xs text-muted-foreground">
          <div>
            <p>Issued {DATE.format(new Date(cert.issued_at))}</p>
            {cert.revoked && cert.revoked_at && <p className="text-destructive">Revoked {DATE.format(new Date(cert.revoked_at))}</p>}
          </div>
          <div className="text-right">
            <p className="font-mono text-sm text-foreground">{cert.code}</p>
            <p>Verify at {publicEnv.NEXT_PUBLIC_SITE_URL.replace(/^https?:\/\//, "").replace(/\/$/, "")}/certificates/{cert.code}</p>
          </div>
        </div>
        {cert.revoked && (
          <span className="absolute inset-0 grid place-items-center">
            <span className="-rotate-12 rounded-md border-4 border-destructive px-6 py-2 text-3xl font-bold uppercase tracking-widest text-destructive">Revoked</span>
          </span>
        )}
      </article>
    </div>
  );
}

export default function CertificatePage({ params }: PageProps<"/certificates/[code]">) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 print:p-0">
      <Suspense fallback={<Skeleton className="aspect-[1.414/1] w-full rounded-xl" />}>
        <Certificate params={params} />
      </Suspense>
    </div>
  );
}
