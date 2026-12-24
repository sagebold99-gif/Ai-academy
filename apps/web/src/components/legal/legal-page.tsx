import Link from "next/link";
import type { ReactNode } from "react";
import { POLICIES_UPDATED } from "@/lib/legal";

export const POLICY_LINKS = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/refunds", label: "Refunds" },
  { href: "/contact", label: "Contact" },
] as const;

/** Shared frame for the policy pages: title, last-updated date, readable text width, links to the others. */
export function LegalPage({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">Last updated {POLICIES_UPDATED}</p>
        {intro && <div className="text-muted-foreground">{intro}</div>}
      </header>
      <div className="flex flex-col gap-6 leading-relaxed [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight [&_li]:ml-5 [&_li]:list-disc [&_section]:flex [&_section]:flex-col [&_section]:gap-2 [&_a]:underline">
        {children}
      </div>
      <nav aria-label="Policies" className="flex flex-wrap gap-4 border-t pt-4 text-sm text-muted-foreground">
        {POLICY_LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="hover:text-foreground">{l.label}</Link>
        ))}
      </nav>
    </div>
  );
}

/** "email or phone" line, built only from what is set. */
export function ContactLine({ email, phone }: { email: string | null; phone: string | null }) {
  if (!email && !phone) return <>through the Help page in your dashboard</>;
  return (
    <>
      {email && <>by email at <a href={`mailto:${email}`}>{email}</a></>}
      {email && phone && " or "}
      {phone && <>by phone on <a href={`tel:${phone.replace(/[^+0-9]/g, "")}`}>{phone}</a></>}
    </>
  );
}
