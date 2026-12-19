import type { Metadata } from "next";
import Link from "next/link";
import { LocalTime } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { ORDER_STATUS, documentHref, statusKey } from "@/lib/lms/billing";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Orders and invoices" };

export default async function MyOrders() {
  await requireUser("/dashboard/orders");
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_orders");
  const orders = data ?? [];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Orders and invoices</h1>
        <p className="text-sm text-muted-foreground">Every paid order has a GST invoice you can print or save as a PDF.</p>
      </div>
      {orders.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No orders yet</CardTitle>
            <CardDescription>
              Paid courses show here once you check out. <Link href="/courses" className="underline">Explore courses</Link>
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Table>
          <THead><TR><TH>Placed</TH><TH>Course</TH><TH className="text-right">Total</TH><TH>Status</TH><TH>Invoice</TH></TR></THead>
          <TBody>
            {orders.map((o) => {
              const st = ORDER_STATUS[statusKey(o)];
              return (
                <TR key={o.id}>
                  <TD><Link href={`/dashboard/orders/${o.id}`} className="underline-offset-4 hover:underline"><LocalTime iso={o.created_at} /></Link></TD>
                  <TD><Link href={`/dashboard/orders/${o.id}`} className="font-medium hover:underline">{o.course_title}</Link></TD>
                  <TD className="text-right tabular-nums">{formatINR(o.total_paise)}</TD>
                  <TD><Badge variant={st.variant}>{st.label}</Badge></TD>
                  <TD className="font-mono text-xs">
                    {o.invoice_number ? <Link href={documentHref(o.invoice_number)} className="underline">{o.invoice_number}</Link> : "—"}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </div>
  );
}
