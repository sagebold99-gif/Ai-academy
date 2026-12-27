import type { Metadata } from "next";
import { Suspense } from "react";
import { MailX } from "lucide-react";
import { LinkForm, type LinkPageProps } from "../../newsletter/link-page";
import { startReminders, stopReminders } from "./actions";

export const metadata: Metadata = { title: "Reminder emails", robots: { index: false } };

/** The "Stop reminders" link in reminder emails. Opening it changes nothing; the buttons do. */
export default function RemindersPage(props: LinkPageProps) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div className="flex flex-col gap-2">
        <MailX className="size-8 text-primary" />
        <h1 className="text-2xl font-semibold tracking-tight">Stop reminder emails</h1>
        <p className="text-sm text-muted-foreground">
          This stops first-week tips, course reminders, live class reminders and course suggestions. You&rsquo;ll still get answers to your questions,
          receipts, certificates and account emails.
        </p>
      </div>
      <Suspense fallback={<div className="h-10" />}>
        <LinkForm {...props} action={stopReminders} label="Stop reminders" pendingText="Stopping…" />
      </Suspense>
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer">Changed your mind?</summary>
        <div className="mt-3">
          <Suspense fallback={<div className="h-10" />}>
            <LinkForm {...props} action={startReminders} label="Turn reminders back on" pendingText="Saving…" />
          </Suspense>
        </div>
      </details>
    </div>
  );
}
