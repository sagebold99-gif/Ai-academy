"use client";
import { useState } from "react";
import { Check, Copy, Download, ExternalLink, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Actions on a certificate page. Everyone can copy the link or download the PDF; the LinkedIn buttons are passed only
 * to the learner who owns the certificate. Without `pdfUrl` (a name in a script the PDF fonts don't have) the button
 * opens the browser's print window instead.
 */
export function CertificateShareActions({ url, pdfUrl, linkedIn }: { url: string; pdfUrl?: string; linkedIn?: { addToProfileUrl: string; shareUrl: string } }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link", url);
    }
  }
  return (
    <div className="flex flex-col gap-2.5">
      {pdfUrl ? (
        // A plain link, not next/link: the response is a file, so it must not be prefetched or routed.
        <a href={pdfUrl} className={buttonVariants({ size: "lg", className: "h-11 w-full" })}>
          <Download /> Download PDF
        </a>
      ) : (
        <>
          <Button type="button" size="lg" className="h-11 w-full" onClick={() => window.print()}>
            <Printer /> Save as PDF
          </Button>
          <p className="text-xs text-muted-foreground">This opens your browser&apos;s print window. Pick &ldquo;Save as PDF&rdquo; there.</p>
        </>
      )}
      {linkedIn && (
        <>
      <a
        href={linkedIn.addToProfileUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(buttonVariants({ size: "lg" }), "h-11 w-full bg-[#0a66c2] text-white hover:bg-[#004182]")}
      >
        Add to LinkedIn profile <ExternalLink />
      </a>
      <a href={linkedIn.shareUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 w-full" })}>
        Post on LinkedIn <ExternalLink />
      </a>
        </>
      )}
      <Button type="button" variant="outline" size="lg" className="h-11 w-full" onClick={copy} aria-live="polite">
        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
      </Button>
    </div>
  );
}
