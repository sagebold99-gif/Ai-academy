import type { Metadata } from "next";
import { headers } from "next/headers";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell, LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/dal";
import { nowMs } from "@/lib/lms/live";
import { COMMISSION_STATUS, PAYOUT_STATUS, type AffiliateSummary } from "@/lib/lms/referrals";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils";
import { requestPayout, savePayoutUpi } from "./actions";
import { CopyLink } from "./copy-link";

export const metadata: Metadata = { title: "Affiliate" };

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-2xl font-semibold tabular-nums leading-none">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{label}{hint ? ` · ${hint}` : ""}</p>
    </div>
  );
}

async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function AffiliatePortal() {
  const user = await requireRole(["affiliate"], "/affiliate");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("affiliate_summary");
  if (error || !data) {
    return <p className="text-sm text-muted-foreground">Your affiliate account isn&apos;t available right now.</p>;
  }
  const s = data as unknown as AffiliateSummary;
  const [{ data: commissions }, { data: payouts }, origin] = await Promise.all([
    supabase.rpc("my_commissions", { _limit: 100 }),
    supabase.rpc("my_payouts"),
    siteOrigin(),
  ]);
  const link = `${origin}/?ref=${s.code}`;
  const now = nowMs();
  const canRequest = !s.open_payout && s.upi_id && s.available_paise >= s.min_payout_paise;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Affiliate</h1>
        <p className="text-sm text-muted-foreground">
          Earn {s.commission_pct}% of the course price (before GST) for each learner who joins through your link within
          {" "}{s.attribution_days} days and buys a course.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Your link</CardTitle>
          <CardDescription>
            Code <span className="font-mono">{s.code}</span>
            {!s.is_active && <Badge variant="destructive" className="ml-2">Paused by an admin</Badge>}
          </CardDescription>
        </CardHeader>
        <CardContent><CopyLink url={link} /></CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Sign-ups" value={String(s.signups)} hint={`${s.sales} sales`} />
        <Stat label="On hold" value={formatINR(s.on_hold_paise)} hint={`${s.hold_days}-day refund window`} />
        <Stat label="Available" value={formatINR(s.available_paise)} hint={`min ${formatINR(s.min_payout_paise)}`} />
        <Stat label="Paid to you" value={formatINR(s.paid_paise)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payout account</CardTitle>
            <CardDescription>Payouts are sent by UPI after an admin approves them.</CardDescription>
          </CardHeader>
          <CardContent>
            <FormShell action={savePayoutUpi} submitLabel={s.upi_id ? "Update UPI ID" : "Save UPI ID"}>
              <Field name="upi_id" label="UPI ID" hint={s.open_payout ? "Locked while a payout is in progress." : "Like name@okbank. Check it carefully: money goes here."}>
                <Input id="upi_id" name="upi_id" defaultValue={s.upi_id ?? ""} placeholder="name@bank" autoComplete="off" disabled={Boolean(s.open_payout)} required />
              </Field>
            </FormShell>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Request a payout</CardTitle>
            <CardDescription>
              {s.open_payout
                ? `${formatINR(s.open_payout.amount_paise)} is ${s.open_payout.status === "approved" ? "approved and being sent" : "waiting for approval"}.`
                : !s.upi_id
                  ? "Add your UPI ID first."
                  : s.available_paise < s.min_payout_paise
                    ? `You can ask once ${formatINR(s.min_payout_paise)} is available.`
                    : `Ask for your available ${formatINR(s.available_paise)}.`}
            </CardDescription>
          </CardHeader>
          {canRequest && (
            <CardContent>
              <ActionButton action={requestPayout} fields={{}} pendingText="Requesting…">Request {formatINR(s.available_paise)}</ActionButton>
            </CardContent>
          )}
        </Card>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Sales</h2>
        {(commissions ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No sales yet. Share your link to get started.</p>
        ) : (
          <Table>
            <THead><TR><TH>Date</TH><TH>Course</TH><TH className="text-right">Sale</TH><TH className="text-right">You earn</TH><TH>Status</TH></TR></THead>
            <TBody>
              {(commissions ?? []).map((c) => (
                <TR key={c.id}>
                  <TD><LocalTime iso={c.created_at} /></TD>
                  <TD>{c.kind === "clawback" ? `Refund: ${c.course_title ?? "course"}` : c.course_title ?? "Course"}</TD>
                  <TD className="text-right tabular-nums">{formatINR(c.sale_paise)}</TD>
                  <TD className="text-right tabular-nums">{formatINR(c.amount_paise)}</TD>
                  <TD>
                    {c.status === "pending" && !c.in_payout && Date.parse(c.available_at) > now
                      ? <span className="text-sm">On hold until <LocalTime iso={c.available_at} /></span>
                      : <span className="text-sm">{c.in_payout && c.status === "pending" ? "In a payout request" : COMMISSION_STATUS[c.status] ?? c.status}</span>}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Payouts</h2>
        {(payouts ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No payouts yet.</p>
        ) : (
          <Table>
            <THead><TR><TH>Requested</TH><TH className="text-right">Amount</TH><TH>UPI ID</TH><TH>Status</TH><TH>Reference</TH></TR></THead>
            <TBody>
              {(payouts ?? []).map((p) => (
                <TR key={p.id}>
                  <TD><LocalTime iso={p.requested_at} /></TD>
                  <TD className="text-right tabular-nums">{formatINR(p.amount_paise)}</TD>
                  <TD className="font-mono text-xs">{p.upi_id}</TD>
                  <TD>
                    <Badge variant={PAYOUT_STATUS[p.status]?.variant ?? "outline"}>{PAYOUT_STATUS[p.status]?.label ?? p.status}</Badge>
                    {p.note && <p className="mt-1 text-xs text-muted-foreground">{p.note}</p>}
                  </TD>
                  <TD className="font-mono text-xs">{p.reference ?? "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>
      <p className="text-xs text-muted-foreground">Signed in as {user.email}. Buyers&apos; names are never shown to affiliates.</p>
    </div>
  );
}
