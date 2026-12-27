import type { Metadata } from "next";
import { Mail } from "lucide-react";
import { Field, FormShell } from "@/components/form-shell";
import { Input } from "@/components/ui/input";
import { subscribeNewsletter } from "./actions";

export const metadata: Metadata = {
  title: "Newsletter",
  description: "One short email on Fridays: what changed in AI this week, in plain words.",
  alternates: { canonical: "/newsletter" },
};

export default function NewsletterPage() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div className="flex flex-col gap-2">
        <Mail className="size-8 text-primary" />
        <h1 className="text-2xl font-semibold tracking-tight">The Ship AI Academy newsletter</h1>
        <p className="text-sm text-muted-foreground">
          One short email on Fridays: what changed in AI this week and why it matters, in plain words. We send a link to
          confirm your address first, and every email has a link to unsubscribe.
        </p>
      </div>
      <FormShell action={subscribeNewsletter} submitLabel="Sign up" pendingText="Signing up…">
        <Field name="email" label="Email">
          <Input id="email" name="email" type="email" autoComplete="email" maxLength={254} required />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="offers" className="mt-1" />
          <span>Also email me when courses are on offer (a few times a year)</span>
        </label>
      </FormShell>
      <p className="text-xs text-muted-foreground">
        We use your address for this newsletter, and for offer emails only if you tick the box. We never share it.
      </p>
    </div>
  );
}
