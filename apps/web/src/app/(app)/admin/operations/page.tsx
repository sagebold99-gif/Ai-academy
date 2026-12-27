import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MetaCard, MetaList, type Meta } from "@/components/ui/meta-card";
import { requireRole } from "@/lib/auth/dal";
import type { OfficeAction, Operations, Superadmin } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { AutoForm, MailForm, MarkForm } from "./forms";

export const metadata: Metadata = { title: "Operations" };

const SWITCHES: { action: OfficeAction; title: string; who: string; what: string }[] = [
  {
    action: "help.reply_facts", title: "Payment and onboarding replies", who: "Lekha and Kiran, checked by Vera",
    what: "Answers to signed-in learners about their orders, invoices, courses, progress and certificates, filled from their own records.",
  },
  {
    action: "mail.send", title: "Email replies to people with no account", who: "Neha, checked by Vera",
    what: "Answers from the public course list and policies. Nothing from any account ever goes into an email.",
  },
  {
    action: "admissions.send", title: "Course suggestions for new sign-ups", who: "Neha, checked by Vera",
    what: "One email that suggests one or two courses from what the person wrote in their profile.",
  },
];

const n = (v: number) => formatNumber(v ?? 0);

function Path({ title, description, items, href, link }: { title: string; description: string; items: Meta[]; href: string; link: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <MetaList items={items} />
        <Link href={href} className="text-sm underline underline-offset-4">{link}</Link>
      </CardContent>
    </Card>
  );
}

export default async function OperationsPage() {
  await requireRole(["admin"], "/admin/operations");
  const supabase = await createClient();
  const [res, owner] = await Promise.all([supabase.rpc("ops_admin_operations"), supabase.rpc("ops_superadmin")]);
  const canDecide = ((owner.data ?? []) as Superadmin[])[0]?.is_me ?? false;
  const o = res.error ? null : (res.data as unknown as Operations);
  const heading = (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Operations</h1>
      <p className="mt-1 text-muted-foreground">
        New sign-ups, help requests, payments and email, and which agent has each one. The last 30 days.
      </p>
    </div>
  );
  if (!o) {
    const missing = res.error?.code === "PGRST202" || res.error?.code === "42883";
    return (
      <div className="flex flex-col gap-6">
        {heading}
        <p className="text-sm text-muted-foreground">
          {missing ? "This page starts once the operations update is on this database." : "The numbers can't be read right now. Please reload the page."}
        </p>
      </div>
    );
  }
  const waiting = Object.values(o.waiting_for_you).reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-6">
      {heading}
      {o.stopped && <p className="text-sm text-destructive">The stop switch is on: nothing is read or sent by the agents until you release it on Agent team.</p>}
      <p className="text-sm">
        {waiting > 0 ? <><b>{n(waiting)}</b> waiting for you on <Link href="/admin/approvals" className="underline underline-offset-4">Approvals</Link>.</> : "Nothing from these paths is waiting for you."}
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Path title="New sign-ups" description="Welcome email, then a course suggestion, then their first lesson." href="/admin/users" link="Users and roles"
          items={[
            { label: "Signed up", value: n(o.onboarding.signed_up) }, { label: "Welcomed", value: n(o.onboarding.welcomed) },
            { label: "Got a suggestion", value: n(o.onboarding.suggested) }, { label: "Joined a course", value: n(o.onboarding.joined_course) },
            { label: "Did a lesson", value: n(o.onboarding.did_lesson) },
          ]} />
        <Path title="Help requests" description="From the site, and from learners who write to us by email." href="/admin/help" link="Help requests"
          items={[
            { label: "Received", value: n(o.help.received) }, { label: "By email", value: n(o.help.by_email) }, { label: "Answered", value: n(o.help.answered) },
            { label: "Answered from records, without you", value: n(o.help.answered_alone) }, { label: "Still open", value: n(o.help.open) },
          ]} />
        <Path title="Payments" description="Agents look up and explain. Refunds and any change to money are yours." href="/admin/billing" link="Billing"
          items={[
            { label: "Questions", value: n(o.payments.questions) }, { label: "Paid orders", value: n(o.payments.paid) }, { label: "Waiting for payment", value: n(o.payments.open_orders) },
            { label: "Paid, course not open", value: o.payments.paid_not_opened > 0 ? <span className="text-destructive">{n(o.payments.paid_not_opened)}</span> : "0" },
          ]} />
        <Path title="Email" description="What came in to hello@, support@ and billing@, and what the site sent." href="/admin/help" link="Help requests"
          items={[
            { label: "Read", value: n(o.mail.read) }, { label: "From learners", value: n(o.mail.ticket) }, { label: "From others", value: n(o.mail.question) },
            { label: "Sender not proven", value: n(o.mail.unverified) }, { label: "Automatic, skipped", value: n(o.mail.ignored) },
            { label: "Over the daily limit", value: n(o.mail.over_limit) }, { label: "Emails sent", value: n(o.emails.sent) },
            { label: "Failed", value: o.emails.failed > 0 ? <span className="text-destructive">{n(o.emails.failed)}</span> : "0" },
          ]} />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">What may go out without you</h2>
        <p className="text-sm text-muted-foreground">
          Always yours, on or off: refunds, money that moved, discounts, cancelling, changing an account, complaints, safety, and anything the records don&apos;t settle.
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          {SWITCHES.map((s) => {
            const on = o.levels[s.action] === "sampled";
            return (
              <MetaCard key={s.action} title={s.title} badge={<Badge variant={on ? "default" : "secondary"}>{on ? "sent by the agents" : "wait for you"}</Badge>}
                meta={[{ label: "Who", value: s.who }]} actions={canDecide ? <AutoForm key={String(on)} action={s.action} on={on} /> : undefined}>
                <p className="text-sm">{s.what}</p>
              </MetaCard>
            );
          })}
          <MetaCard title="Read the mailbox" badge={<Badge variant={o.mailbox.enabled ? "default" : "secondary"}>{o.mailbox.enabled ? "on" : "off"}</Badge>}
            meta={o.mailbox.last_ok_at ? [{ label: "Last read", value: formatDateTime(o.mailbox.last_ok_at) }] : []}
            actions={canDecide ? <MailForm key={String(o.mailbox.enabled)} on={o.mailbox.enabled} /> : undefined}>
            <p className="text-sm">
              Every 5 minutes the site looks for new mail to hello@, support@ and billing@. It can only read. Mail that arrived before you turn this on is never opened.
            </p>
            {o.mailbox.enabled && o.mailbox.last_error && <p className="text-sm text-destructive">{o.mailbox.last_error}</p>}
          </MetaCard>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Sent without you</h2>
        {o.recent.length === 0 && <p className="text-sm text-muted-foreground">Nothing yet.</p>}
        <div className="grid gap-4 lg:grid-cols-2">
          {o.recent.map((r) => (
            <MetaCard key={r.id} title={r.subject ?? "Course suggestion"}
              badge={r.verdict ? <Badge variant={r.verdict === "right" ? "secondary" : "destructive"}>{r.verdict}</Badge> : undefined}
              meta={[{ label: "Kind", value: SWITCHES.find((s) => s.action === r.action)?.title ?? r.action }, { label: "Sent", value: formatDateTime(r.sent_at) }]}
              actions={canDecide && !r.verdict ? <MarkForm id={r.id} /> : undefined}>
              <p className="text-sm whitespace-pre-wrap">{r.reply}</p>
            </MetaCard>
          ))}
        </div>
        {o.recent.length > 0 && (
          <p className="text-sm text-muted-foreground">Wrong turns that kind of reply off and opens the request again.</p>
        )}
      </section>
    </div>
  );
}
