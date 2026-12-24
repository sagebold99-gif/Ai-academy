import { z } from "zod";
import { publicEnv } from "@/lib/env";
import { legalDetails } from "@/lib/legal";
import { canDrawCertificatePdf, renderCertificatePdf } from "@/lib/lms/certificate-pdf";
import { certificateDisplayUrl, certificateUrl } from "@/lib/lms/certificate-share";
import { verifyCertificate } from "@/lib/lms/certificates";

const Params = z.object({ code: z.string().trim().min(8).max(40).regex(/^[A-Za-z0-9-]+$/) });
const NO_STORE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

/**
 * The certificate as a PDF download. Public on purpose, like the verify page: whoever has the code already sees
 * everything printed here. Never cached, so a revoked certificate stops downloading at once.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const parsed = Params.safeParse(await params);
  const cert = parsed.success ? await verifyCertificate(parsed.data.code) : null;
  if (!cert) return new Response("We couldn't find that certificate.", { status: 404, headers: NO_STORE });
  if (cert.revoked) return new Response("This certificate was revoked and can't be downloaded.", { status: 410, headers: NO_STORE });

  const verifyUrl = certificateUrl(publicEnv.NEXT_PUBLIC_SITE_URL, cert.code);
  // The certificate page offers the browser's print window for scripts the bundled fonts don't have.
  if (!(await canDrawCertificatePdf(cert))) {
    return new Response(null, { status: 303, headers: { ...NO_STORE, Location: `/certificates/${encodeURIComponent(cert.code)}` } });
  }
  const pdf = await renderCertificatePdf({ cert, verifyUrl, verifyDisplay: certificateDisplayUrl(verifyUrl), legalName: legalDetails().name });
  return new Response(pdf, {
    headers: { ...NO_STORE, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="AI-Academy-Certificate-${cert.code}.pdf"` },
  });
}
