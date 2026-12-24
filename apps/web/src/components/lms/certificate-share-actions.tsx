"use client";
import { useState } from "react";
import { Check, Copy, ExternalLink, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Actions on a certificate page. Everyone can copy the link or save a PDF; the LinkedIn buttons are passed only to
 * the learner who owns the certificate.
 */
export function CertificateShareActions({ url, linkedIn }: { url: string; linkedIn?: { addToProfileUrl: string; shareUrl: string } }) {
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
      <div className="grid grid-cols-2 gap-2.5">
        <Button type="button" variant="outline" size="lg" className="h-11" onClick={copy} aria-live="polite">
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
        </Button>
        <Button type="button" variant="outline" size="lg" className="h-11" onClick={() => window.print()}>
          <Printer /> Save as PDF
        </Button>
      </div>
    </div>
  );
}
