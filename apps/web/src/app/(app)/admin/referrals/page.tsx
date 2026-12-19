import type { Metadata } from "next";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell, LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/dal";
import { PAYOUT_STATUS, type ReferralSettings } from "@/lib/lms/referrals";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils";
import { decidePayout, saveReferralSettings, updateReferralCode } from "./actions";

export const metadata: Metadata = { title: "Referrals & payouts" };

export default async function AdminReferrals() {
  const me = await requireRole(["admin"], "/admin/referrals");
  const supabase = await createClient();
  const [{ data: settingsRaw }, { data: affiliates }, { data: payouts }] = await Promise.all([
    supabase.rpc("admin_referral_settings"),
    supabase.rpc("admin_affiliates"),
    supabase.rpc("admin_payouts", {}),
  ]);
  const st = settingsRaw as unknown as ReferralSettings | null;
  const open = (payouts ?? []).filter((p) => p.status === "requested" || p.status === "approved");
  const closed = (payouts ?? []).filter((p) => p.status === "paid" || p.status === "rejected");

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Referrals &amp; payouts</h1>
        <p className="text-sm text-muted-foreground">
          Give someone the Affiliate role on Users &amp; roles to make them an affiliate. Payouts are sent by UPI outside
          the app; record the reference here once the money has gone.
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Payouts waiting ({open.length})</h2>
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing waiting.</p>
        ) : (
          open.map((p) => (
            <Card key={p.id}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base">{formatINR(p.amount_paise)} to {p.full_name ?? p.email}</CardTitle>
                  <CardDescription>
                    UPI <span className="font-mono">{p.upi_id}</span> · {p.commission_count} entries · requested <LocalTime iso={p.requested_at} />
                  </CardDescription>
                </div>
                <Badge variant={PAYOUT_STATUS[p.status]?.variant}>{PAYOUT_STATUS[p.status]?.label}</Badge>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {p.affiliate_id === me.id ? (
                  <p className="text-sm text-muted-foreground">This is your own payout, so another admin has to decide it.</p>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    {p.status === "requested" ? (
                      <ActionButton action={decidePayout} fields={{ payoutId: p.id, decision: "approve" }} pendingText="Approving…">Approve</ActionButton>
                    ) : (
                      <FormShell action={decidePayout} submitLabel="Mark as paid" pendingText="Saving…">
                        <input type="hidden" name="payoutId" value={p.id} />
                        <input type="hidden" name="decision" value="paid" />
                        <Field name="reference" id={`ref-${p.id}`} label="UPI or bank reference" hint="From your bank app, after you have sent the money.">
                          <Input id={`ref-${p.id}`} name="reference" maxLength={64} autoComplete="off" required />
                        </Field>
                      </FormShell>
                    )}
                    <FormShell action={decidePayout} submitLabel="Reject" pendingText="Rejecting…">
                      <input type="hidden" name="payoutId" value={p.id} />
                      <input type="hidden" name="decision" value="reject" />
                      <Field name="note" id={`note-${p.id}`} label="Reason" hint="The affiliate sees this. The money returns to their balance.">
                        <Input id={`note-${p.id}`} name="note" maxLength={500} required />
                      </Field>
                    </FormShell>
                  </div>
                )}
              </CardContent>
            </Card>
          ))
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Affiliates</h2>
        {(affiliates ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No affiliates yet.</p>
        ) : (
          <Table>
            <THead><TR><TH>Affiliate</TH><TH>Code</TH><TH className="text-right">Sign-ups</TH><TH className="text-right">Sales</TH><TH className="text-right">Available</TH><TH className="text-right">Paid</TH><TH>Code settings</TH></TR></THead>
            <TBody>
              {(affiliates ?? []).map((a) => (
                <TR key={a.affiliate_id}>
                  <TD>
                    <p className="font-medium">{a.full_name ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">{a.email}</p>
                  </TD>
                  <TD className="font-mono text-xs">{a.code ?? "Not opened yet"}</TD>
                  <TD className="text-right tabular-nums">{a.signups}</TD>
                  <TD className="text-right tabular-nums">{a.sales}</TD>
                  <TD className="text-right tabular-nums">{formatINR(a.available_paise)}</TD>
                  <TD className="text-right tabular-nums">{formatINR(Number(a.paid_paise))}</TD>
                  <TD>
                    {a.code ? (
                      <FormShell action={updateReferralCode} submitLabel="Save" size="sm" className="gap-2">
                        <input type="hidden" name="affiliateId" value={a.affiliate_id} />
                        <div className="flex gap-2">
                          <NativeSelect name="is_active" defaultValue={String(a.is_active)} aria-label="Code status" className="w-28">
                            <option value="true">Active</option>
                            <option value="false">Paused</option>
                          </NativeSelect>
                          <Input name="commission_pct" type="number" min={0} max={90} defaultValue={a.commission_pct ?? ""}
                            placeholder={`${st?.commission_pct ?? 20}%`} aria-label="Own commission %" className="w-24" />
                        </div>
                      </FormShell>
                    ) : (
                      <span className="text-xs text-muted-foreground">Created when they open their portal</span>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>

      {st && (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-base">Programme settings</CardTitle>
            <CardDescription>Changes apply to new sales. Commissions already booked keep their rate. Last changed <LocalTime iso={st.updated_at} />.</CardDescription>
          </CardHeader>
          <CardContent>
            <FormShell action={saveReferralSettings} submitLabel="Save settings">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="commission_pct" label="Commission (%)" hint="Of the price before GST. 0 to 90.">
                  <Input id="commission_pct" name="commission_pct" type="number" min={0} max={90} defaultValue={st.commission_pct} required />
                </Field>
                <Field name="hold_days" label="Refund window (days)" hint="Commission becomes payable after this.">
                  <Input id="hold_days" name="hold_days" type="number" min={0} max={120} defaultValue={st.hold_days} required />
                </Field>
                <Field name="attribution_days" label="Link window (days)" hint="How new an account must be to count as referred.">
                  <Input id="attribution_days" name="attribution_days" type="number" min={1} max={365} defaultValue={st.attribution_days} required />
                </Field>
                <Field name="min_payout" label="Minimum payout (Rs)">
                  <Input id="min_payout" name="min_payout" inputMode="decimal" defaultValue={(st.min_payout_paise / 100).toString()} required />
                </Field>
              </div>
            </FormShell>
          </CardContent>
        </Card>
      )}

      {closed.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Past payouts</h2>
          <Table>
            <THead><TR><TH>Requested</TH><TH>Affiliate</TH><TH className="text-right">Amount</TH><TH>Status</TH><TH>Reference or reason</TH></TR></THead>
            <TBody>
              {closed.map((p) => (
                <TR key={p.id}>
                  <TD><LocalTime iso={p.requested_at} /></TD>
                  <TD>{p.full_name ?? p.email}</TD>
                  <TD className="text-right tabular-nums">{formatINR(p.amount_paise)}</TD>
                  <TD><Badge variant={PAYOUT_STATUS[p.status]?.variant}>{PAYOUT_STATUS[p.status]?.label}</Badge></TD>
                  <TD className="text-xs">{p.reference ?? p.note ?? "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </section>
      )}
    </>
  );
}
