import { TermTip } from "@/components/ui/tooltip";
import { PRICE_TERMS } from "@/lib/lms/price-terms";
import { formatINR } from "@/lib/utils";

type Amounts = {
  list_paise: number;
  coupon_code: string | null;
  discount_paise: number;
  taxable_paise: number;
  gst_rate: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  total_paise: number;
};

/** Price, coupon, GST split and total, as on the invoice. */
export function PriceBreakdown({ q }: { q: Amounts }) {
  const half = q.gst_rate / 2;
  const row = (label: React.ReactNode, paise: number, negative = false) => (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right tabular-nums">{negative ? `− ${formatINR(paise)}` : formatINR(paise)}</dd>
    </>
  );
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
      {row("Course price", q.list_paise)}
      {q.discount_paise > 0 && row(<>Coupon <span className="font-mono">{q.coupon_code}</span></>, q.discount_paise, true)}
      {q.discount_paise > 0 && row(<TermTip content={PRICE_TERMS.taxable}>Taxable value</TermTip>, q.taxable_paise)}
      {q.igst_paise > 0
        ? row(<><TermTip content={PRICE_TERMS.igst}>IGST</TermTip> ({q.gst_rate}%)</>, q.igst_paise)
        : (
          <>
            {row(<><TermTip content={PRICE_TERMS.cgstSgst}>CGST</TermTip> ({half}%)</>, q.cgst_paise)}
            {row(<><TermTip content={PRICE_TERMS.cgstSgst}>SGST</TermTip> ({half}%)</>, q.sgst_paise)}
          </>
        )}
      <dt className="border-t border-border pt-2 font-medium">Total</dt>
      <dd className="border-t border-border pt-2 text-right text-base font-semibold tabular-nums">{formatINR(q.total_paise)}</dd>
    </dl>
  );
}
