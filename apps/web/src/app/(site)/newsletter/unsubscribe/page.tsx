import type { Metadata } from "next";
import { Suspense } from "react";
import { MailX } from "lucide-react";
import { unsubscribeNewsletter } from "../actions";
import { LinkForm, type LinkPageProps } from "../link-page";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };

export default function UnsubscribeNewsletterPage(props: LinkPageProps) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div className="flex flex-col gap-2">
        <MailX className="size-8 text-primary" />
        <h1 className="text-2xl font-semibold tracking-tight">Unsubscribe from the newsletter</h1>
        <p className="text-sm text-muted-foreground">Press the button and we&rsquo;ll stop sending you the Ship AI Academy newsletter.</p>
      </div>
      <Suspense fallback={<div className="h-10" />}>
        <LinkForm {...props} action={unsubscribeNewsletter} label="Unsubscribe" pendingText="Unsubscribing…" />
      </Suspense>
    </div>
  );
}
