import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { Field, FormShell } from "@/components/form-shell";
import { Input } from "@/components/ui/input";
import { lookupCertificate } from "./actions";

export const metadata: Metadata = {
  title: "Verify a certificate",
  description: "Check that a Ship AI Academy certificate is genuine.",
};

export default function VerifyLookup() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div className="flex flex-col gap-2">
        <ShieldCheck className="size-8 text-primary" />
        <h1 className="text-2xl font-semibold tracking-tight">Verify a certificate</h1>
        <p className="text-sm text-muted-foreground">Enter the code printed at the bottom of the certificate.</p>
      </div>
      <FormShell action={lookupCertificate} submitLabel="Check" pendingText="Checking…">
        <Field name="code" label="Certificate code">
          <Input id="code" name="code" placeholder="AIA-XXXX-XXXX-XXXX" autoComplete="off" required className="font-mono uppercase" />
        </Field>
      </FormShell>
    </div>
  );
}
