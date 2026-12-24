# Course completion certificates

How the certificate a learner gets after finishing a course looks and works. Scoring rules and how a certificate is
claimed or revoked are in [phase-5.md](phase-5.md).

## What a certificate shows

One A4 landscape sheet, always on light "paper" whatever the site theme:

- AI Academy logo and the certificate ID (`AIA-XXXX-XXXX-XXXX`) at the top
- "Certificate of completion", the learner's name, the course title, the final score and the instructor (when set)
- Date of issue (India time), the AI Academy seal, and a signature line "For AI Academy, Authorised signatory".
  No signature image is printed. If Rishi wants one, it can be added as an image later.
- A QR code and the printed address of the public verify page
- "Issued by AI Academy", plus the registered business name from `LEGAL_NAME` when that is set (see
  [policy-pages.md](policy-pages.md))

Everything comes from `verify_certificate()`, which returns only what is printed (no user ids or emails). The
certificate keeps the name, course title and score from the day it was issued, so certificates issued before the
redesign show in the new layout without being reissued.

## Where it lives

| Piece | File |
| --- | --- |
| Public page `/certificates/<code>` | `apps/web/src/app/(site)/certificates/[code]/page.tsx` |
| The certificate itself | `apps/web/src/components/lms/certificate-document.tsx` |
| Buttons (download PDF, LinkedIn, copy link) | `apps/web/src/components/lms/certificate-share-actions.tsx` |
| PDF download `/certificates/<code>/pdf` | `apps/web/src/app/(site)/certificates/[code]/pdf/route.ts` |
| PDF drawing (pdfkit) and its fonts | `apps/web/src/lib/lms/certificate-pdf.ts`, `apps/web/src/assets/fonts/` |
| Link builders (verify URL, LinkedIn) | `apps/web/src/lib/lms/certificate-share.ts` |
| QR code encoder (no dependency) | `apps/web/src/lib/qr.ts` |
| Preview image for shared links | `apps/web/src/app/(site)/certificates/[code]/opengraph-image.tsx` |
| Tests | `apps/web/tests/qr.test.ts`, `apps/web/tests/certificate-share.test.ts`, `apps/web/tests/certificate-pdf.test.ts` |

The layout is drawn in A4 pixels (1123 x 794) and converted to container units, so the same certificate scales from a
phone to the printed page. Printing the page still works: it sets `@page { size: A4 landscape;
margin: 0 }` so it prints as one page with the colours kept.

## PDF download

"Download PDF" on the certificate page and on My certificates saves `AI-Academy-Certificate-<code>.pdf`: one A4 page,
vector, about 25 KB. The server draws it with pdfkit, no headless browser, so it runs the same on Vercel and in Docker.

- The PDF repeats the page layout in code. **Change `certificate-document.tsx` and `certificate-pdf.ts` together.**
- Public like the verify page (it prints nothing the page doesn't show). Unknown codes get 404, revoked ones 410, and
  nothing is cached, so a revocation takes effect at once.
- Bundled fonts cover Latin and Devanagari. For a name in another script the button becomes "Save as PDF" and opens the
  browser's print window, which uses the device's own fonts; the download address redirects to the page.

## Sharing

- **Learner who owns the certificate** (signed in, listed by `my_certificates`): "Add to LinkedIn profile" opens
  LinkedIn's add-certification form filled with the course, issuer "AI Academy", issue month, ID and verify link.
  "Post on LinkedIn" opens LinkedIn's share box with the verify page.
- **Anyone else**: copy link and download the PDF. Everyone sees the verified or revoked status and the details.
- Shared links show a preview image with the name, course and issue date (valid certificates only; revoked or
  unknown codes show a generic image). The page stays out of search engines (`noindex`).
- If AI Academy gets a LinkedIn company page, `linkedInAddToProfileUrl` can send its `organizationId` instead of the
  name so the logo shows on learners' profiles.

## Design preview

The approved look was drafted on a design canvas first (sample data only):
https://claude.ai/artifact/JFMuSvVj6XPrm944RrqiGf
