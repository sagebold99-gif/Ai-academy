import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LogoMark } from "@/components/brand";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth/dal";
import type { BillingDocument, BillingParty } from "@/lib/lms/billing";
import { INDIAN_STATES } from "@/lib/indian-states";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Invoice", robots: { index: false } };

const stateName = (code: string | null) => (code ? `${INDIAN_STATES.find((s) => s.code === code)?.name ?? "State"} (${code})` : null);

function Party({ title, p }: { title: string; p: BillingParty }) {
  return (
    <div className="flex flex-col gap-0.5 text-sm">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</p>
      <p className="font-medium">{p.name}</p>
      {p.address && <p className="whitespace-pre-line text-muted-foreground">{p.address}</p>}
      {p.email && <p className="text-muted-foreground">{p.email}</p>}
      {stateName(p.state_code) && <p className="text-muted-foreground">State: {stateName(p.state_code)}</p>}
      {p.gstin && <p className="font-mono text-xs">GSTIN {p.gstin}</p>}
    </div>
  );
}

export default async function BillingDocumentPage({ params }: PageProps<"/dashboard/invoices/[...number]">) {
  const parts = (await params).number.map((s) => decodeURIComponent(s));
  const number = parts.join("/");
  await requireUser(`/dashboard/invoices/${parts.map(encodeURIComponent).join("/")}`);
  if (!/^(INV|CN)\/\d{4}-\d{2}\/\d{6,}$/.test(number)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_billing_document", { _number: number });
  const d = data as unknown as BillingDocument | null;
  if (!d) notFound();
  const credit = d.kind === "credit_note";
  const half = d.gst_rate / 2;
  const sign = credit ? "− " : "";
  const money = (p: number) => `${sign}${formatINR(p)}`;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/dashboard/orders/${d.order_id}`} className="text-sm text-muted-foreground hover:underline">← Order</Link>
        <PrintButton />
      </div>
      <article className="flex flex-col gap-6 rounded-xl border border-border bg-card p-6 sm:p-10 print:border-0 print:p-0 [-webkit-print-color-adjust:exact] [print-color-adjust:exact]">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-9 shrink-0" />
          <span className="text-lg tracking-tight"><span className="font-bold">Ship AI</span> <span className="font-medium text-muted-foreground">Academy</span></span>
        </div>
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">{credit ? "Credit note" : d.seller.gstin ? "Tax invoice" : "Invoice"}</h1>
            <p className="font-mono text-sm">{d.number}</p>
            {credit && d.original_number && <p className="text-xs text-muted-foreground">Against invoice {d.original_number}</p>}
          </div>
          <div className="text-right text-sm">
            <p>Date: {formatDate(d.issued_at, "long")}</p>
            {stateName(d.buyer.state_code) && <p className="text-muted-foreground">Place of supply: {stateName(d.buyer.state_code)}</p>}
          </div>
        </header>

        <div className="grid gap-6 sm:grid-cols-2">
          <Party title="From" p={d.seller} />
          <Party title={credit ? "To" : "Billed to"} p={d.buyer} />
        </div>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
              <th className="py-2 font-medium">Description</th>
              <th className="py-2 font-medium">SAC</th>
              <th className="py-2 text-right font-medium">Taxable value</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border">
              <td className="py-3 pr-4">{d.description}</td>
              <td className="py-3 pr-4 font-mono text-xs">{d.sac_code}</td>
              <td className="py-3 text-right tabular-nums">{money(d.taxable_paise)}</td>
            </tr>
          </tbody>
        </table>

        <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Taxable value</dt><dd className="text-right tabular-nums">{money(d.taxable_paise)}</dd>
          {d.igst_paise > 0 ? (
            <><dt className="text-muted-foreground">IGST ({d.gst_rate}%)</dt><dd className="text-right tabular-nums">{money(d.igst_paise)}</dd></>
          ) : (
            <>
              <dt className="text-muted-foreground">CGST ({half}%)</dt><dd className="text-right tabular-nums">{money(d.cgst_paise)}</dd>
              <dt className="text-muted-foreground">SGST ({half}%)</dt><dd className="text-right tabular-nums">{money(d.sgst_paise)}</dd>
            </>
          )}
          <dt className="border-t border-border pt-2 font-medium">{credit ? "Total credited" : "Total"}</dt>
          <dd className="border-t border-border pt-2 text-right font-semibold tabular-nums">{money(d.total_paise)}</dd>
        </dl>

        {credit && d.reason && <p className="text-sm text-muted-foreground">Reason: {d.reason}</p>}
        <footer className="border-t border-border pt-4 text-xs text-muted-foreground">
          {d.seller.gstin ? "Tax is not payable on reverse charge. " : ""}This is a computer-generated document.
        </footer>
      </article>
    </div>
  );
}
