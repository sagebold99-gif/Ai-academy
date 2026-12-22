import type { Metadata } from "next";
import Link from "next/link";
import { Field, FormShell, IsoDateTimeInput, LocalTime, TzField } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/dal";
import { ORDER_STATUS, documentHref, statusKey, type BillingSettings } from "@/lib/lms/billing";
import { INDIAN_STATES } from "@/lib/indian-states";
import { activePaymentProvider } from "@/lib/payments/provider";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils";
import { ORDER_STATUSES, orderFilterSchema } from "@/lib/validation/billing";
import { recordManualPayment, refundOrder, saveBillingSettings, saveCoupon } from "./actions";

export const metadata: Metadata = { title: "Billing" };

const FILTERS = [{ value: undefined, label: "All" }, ...ORDER_STATUSES.map((s) => ({ value: s, label: ORDER_STATUS[s].label }))];

export default async function AdminBilling({ searchParams }: PageProps<"/admin/billing">) {
  await requireRole(["admin"], "/admin/billing");
  const { status } = orderFilterSchema.parse(await searchParams);
  const supabase = await createClient();
  const [{ data: orders }, { data: coupons }, { data: settingsRaw }, { data: courses }] = await Promise.all([
    supabase.rpc("admin_orders", { _status: status ?? null }),
    supabase.rpc("admin_coupons"),
    supabase.rpc("admin_billing_settings"),
    supabase.from("courses").select("id, title, price_paise").gt("price_paise", 0).order("title"),
  ]);
  const st = settingsRaw as unknown as BillingSettings | null;
  const provider = activePaymentProvider();

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
        <p className="text-sm text-muted-foreground">
          Online payment: {provider ? <span className="font-medium text-foreground">{provider.label}</span> : "not switched on yet"}.
          {" "}Record money received directly (UPI or bank transfer) against an order, and record refunds once the money has gone back.
          The app never moves money itself.
        </p>
      </div>

      {st && (!st.seller_gstin || !st.seller_state_code) && (
        <p role="status" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          Paid checkout is closed: no one can buy a paid course, and payments can&apos;t be recorded, until you save the
          GSTIN and state under Seller details below. GST can&apos;t be charged without them.
        </p>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Orders</h2>
          <nav className="flex flex-wrap gap-1" aria-label="Filter orders">
            {FILTERS.map((f) => (
              <Link key={f.label} href={f.value ? `/admin/billing?status=${f.value}` : "/admin/billing"}
                aria-current={status === f.value ? "page" : undefined}
                className="rounded-md px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent aria-[current=page]:bg-primary/10 aria-[current=page]:font-medium aria-[current=page]:text-primary">
                {f.label}
              </Link>
            ))}
          </nav>
        </div>
        {(orders ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No orders here.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {(orders ?? []).map((o) => {
              const sk = statusKey(o);
              return (
                <Card key={o.id}>
                  <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                    <div>
                      <CardTitle className="text-base">{formatINR(o.total_paise)} · {o.course_title}</CardTitle>
                      <CardDescription>
                        {o.buyer_name} ({o.buyer_email}) · order <span className="font-mono">{o.id.slice(0, 8).toUpperCase()}</span> · placed <LocalTime iso={o.created_at} />
                        {o.coupon_code && <> · coupon <span className="font-mono">{o.coupon_code}</span></>}
                      </CardDescription>
                      {(o.invoice_number || o.credit_note_number) && (
                        <p className="mt-1 flex flex-wrap gap-3 font-mono text-xs">
                          {o.invoice_number && <Link href={documentHref(o.invoice_number)} className="underline">{o.invoice_number}</Link>}
                          {o.credit_note_number && <Link href={documentHref(o.credit_note_number)} className="underline">{o.credit_note_number}</Link>}
                          {o.provider && <span className="text-muted-foreground">via {o.provider}</span>}
                        </p>
                      )}
                    </div>
                    <Badge variant={ORDER_STATUS[sk].variant}>{ORDER_STATUS[sk].label}</Badge>
                  </CardHeader>
                  {(o.status === "created" || o.status === "cancelled" || o.status === "paid") && (
                    <CardContent>
                      {o.status === "paid" ? (
                        <FormShell action={refundOrder} submitLabel="Record refund" pendingText="Recording…" className="max-w-xl">
                          <input type="hidden" name="orderId" value={o.id} />
                          <Field name="reason" id={`reason-${o.id}`} label="Refund reason" hint="Send the money back first. This removes access, issues a credit note and takes back any referral commission.">
                            <Input id={`reason-${o.id}`} name="reason" maxLength={500} required />
                          </Field>
                        </FormShell>
                      ) : (
                        <FormShell action={recordManualPayment} submitLabel="Record payment" pendingText="Recording…" className="max-w-xl">
                          <input type="hidden" name="orderId" value={o.id} />
                          <Field name="reference" id={`ref-${o.id}`} label={`UPI or bank reference for ${formatINR(o.total_paise)}`}
                            hint="Only once the full amount is in the account. This enrolls the learner and issues the invoice.">
                            <Input id={`ref-${o.id}`} name="reference" maxLength={64} autoComplete="off" required />
                          </Field>
                        </FormShell>
                      )}
                    </CardContent>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Coupons</h2>
        {(coupons ?? []).length > 0 && (
          <Table>
            <THead><TR><TH>Code</TH><TH>Discount</TH><TH>Course</TH><TH className="text-right">Used</TH><TH>Window</TH><TH>Status</TH></TR></THead>
            <TBody>
              {(coupons ?? []).map((c) => (
                <TR key={c.code}>
                  <TD className="font-mono text-xs">{c.code}{c.note && <p className="font-sans text-muted-foreground">{c.note}</p>}</TD>
                  <TD className="tabular-nums">{c.kind === "percent" ? `${c.value}%` : formatINR(c.value)}</TD>
                  <TD>{c.course_title ?? "Any course"}</TD>
                  <TD className="text-right tabular-nums">{c.used}{c.max_redemptions ? ` / ${c.max_redemptions}` : ""}</TD>
                  <TD className="text-xs">
                    {c.valid_from ? <LocalTime iso={c.valid_from} /> : "Now"} – {c.valid_until ? <LocalTime iso={c.valid_until} /> : "no end"}
                  </TD>
                  <TD><Badge variant={c.is_active ? "secondary" : "outline"}>{c.is_active ? "Active" : "Paused"}</Badge></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-base">Add or change a coupon</CardTitle>
            <CardDescription>Saving an existing code updates it. Each learner can use a coupon once.</CardDescription>
          </CardHeader>
          <CardContent>
            <FormShell action={saveCoupon} submitLabel="Save coupon" resetOnOk>
              <TzField />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="code" label="Code" hint="3 to 32 letters, digits, - or _">
                  <Input id="code" name="code" maxLength={32} className="uppercase" autoComplete="off" required />
                </Field>
                <Field name="course_id" label="Course">
                  <NativeSelect id="course_id" name="course_id" defaultValue="">
                    <option value="">Any paid course</option>
                    {(courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </NativeSelect>
                </Field>
                <Field name="kind" label="Type">
                  <NativeSelect id="kind" name="kind" defaultValue="percent">
                    <option value="percent">Percent off</option>
                    <option value="flat">Rupees off</option>
                  </NativeSelect>
                </Field>
                <Field name="value" label="Amount" hint="Percent (1 to 100) or rupees, before GST">
                  <Input id="value" name="value" inputMode="decimal" required />
                </Field>
                <Field name="max_redemptions" label="Total uses" hint="Blank for no limit">
                  <Input id="max_redemptions" name="max_redemptions" type="number" min={1} />
                </Field>
                <Field name="is_active" label="Status">
                  <NativeSelect id="is_active" name="is_active" defaultValue="true">
                    <option value="true">Active</option>
                    <option value="false">Paused</option>
                  </NativeSelect>
                </Field>
                <Field name="valid_from" label="Starts" hint="Blank to start now">
                  <IsoDateTimeInput id="valid_from" name="valid_from" iso={null} />
                </Field>
                <Field name="valid_until" label="Ends" hint="Blank for no end">
                  <IsoDateTimeInput id="valid_until" name="valid_until" iso={null} />
                </Field>
                <Field name="note" label="Note" hint="Only admins see this" className="sm:col-span-2">
                  <Input id="note" name="note" maxLength={200} />
                </Field>
              </div>
            </FormShell>
          </CardContent>
        </Card>
      </section>

      {st && (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-base">Seller details and tax</CardTitle>
            <CardDescription>Printed on every new invoice. Invoices already issued keep their details. Last changed <LocalTime iso={st.updated_at} />.</CardDescription>
          </CardHeader>
          <CardContent>
            <FormShell action={saveBillingSettings} submitLabel="Save settings">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="seller_name" label="Business name">
                  <Input id="seller_name" name="seller_name" maxLength={160} defaultValue={st.seller_name} required />
                </Field>
                <Field name="seller_gstin" label="GSTIN" hint="Needed, with the state, before paid courses can be sold">
                  <Input id="seller_gstin" name="seller_gstin" maxLength={15} defaultValue={st.seller_gstin ?? ""} className="uppercase" autoComplete="off" />
                </Field>
                <Field name="seller_state_code" label="State" hint="Decides CGST + SGST or IGST">
                  <NativeSelect id="seller_state_code" name="seller_state_code" defaultValue={st.seller_state_code ?? ""}>
                    <option value="">Not set</option>
                    {INDIAN_STATES.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
                  </NativeSelect>
                </Field>
                <Field name="gst_rate" label="GST rate (%)" hint="0 if you don't charge GST">
                  <Input id="gst_rate" name="gst_rate" type="number" min={0} max={28} defaultValue={st.gst_rate} required />
                </Field>
                <Field name="order_ttl_minutes" label="Payment window (minutes)" hint="How long an unpaid order holds its price">
                  <Input id="order_ttl_minutes" name="order_ttl_minutes" type="number" min={5} max={1440} defaultValue={st.order_ttl_minutes} required />
                </Field>
                <Field name="seller_address" label="Address" className="sm:col-span-2">
                  <Textarea id="seller_address" name="seller_address" maxLength={500} rows={3} defaultValue={st.seller_address ?? ""} />
                </Field>
              </div>
            </FormShell>
          </CardContent>
        </Card>
      )}
    </>
  );
}
