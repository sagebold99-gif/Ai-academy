import type { Metadata } from "next";
import { Suspense } from "react";
import { MailCheck } from "lucide-react";
import { confirmNewsletter } from "../actions";
import { LinkForm, type LinkPageProps } from "../link-page";

export const metadata: Metadata = { title: "Confirm your subscription", robots: { index: false } };

export default function ConfirmNewsletterPage(props: LinkPageProps) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div className="flex flex-col gap-2">
        <MailCheck className="size-8 text-primary" />
        <h1 className="text-2xl font-semibold tracking-tight">Confirm your subscription</h1>
        <p className="text-sm text-muted-foreground">Press the button to start getting the Ship AI Academy newsletter on Fridays.</p>
      </div>
      <Suspense fallback={<div className="h-10" />}>
        <LinkForm {...props} action={confirmNewsletter} label="Confirm" pendingText="Confirming…" />
      </Suspense>
    </div>
  );
}
