/** Shapes returned by the Phase 3 billing RPCs (jsonb results). */

export type Quote = {
  course_id: string;
  /** Missing on quotes from before migration 20261226300000: self-paced. */
  tier?: "self_paced" | "cohort";
  course_title: string;
  course_slug: string;
  list_paise: number;
  coupon_code: string | null;
  discount_paise: number;
  taxable_paise: number;
  gst_rate: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  total_paise: number;
  intra_state: boolean;
  buyer_state_code: string | null;
};

export type OrderStatus = "created" | "paid" | "cancelled" | "refunded";

export type Order = Omit<Quote, "course_slug" | "intra_state" | "buyer_state_code"> & {
  id: string;
  user_id: string;
  course_slug: string | null;
  status: OrderStatus;
  expired: boolean;
  buyer_name: string;
  buyer_email: string;
  buyer_state_code: string | null;
  buyer_gstin: string | null;
  provider: string | null;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  created_at: string;
  expires_at: string;
  paid_at: string | null;
  cancelled_at: string | null;
  refunded_at: string | null;
  refund_reason: string | null;
  invoice_number: string | null;
  credit_note_number: string | null;
};

export type BillingParty = { name: string; email?: string; gstin: string | null; state_code: string | null; address?: string | null };

export type BillingDocument = {
  id: string;
  number: string;
  kind: "invoice" | "credit_note";
  order_id: string;
  issued_at: string;
  seller: BillingParty;
  buyer: BillingParty;
  sac_code: string;
  description: string;
  taxable_paise: number;
  gst_rate: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  total_paise: number;
  reason: string | null;
  original_number: string | null;
  order_status: OrderStatus;
  paid_at: string | null;
};

export type BillingSettings = {
  seller_name: string;
  seller_gstin: string | null;
  seller_state_code: string | null;
  seller_address: string | null;
  sac_code: string;
  gst_rate: number;
  order_ttl_minutes: number;
  updated_at: string;
};

export const ORDER_STATUS: Record<OrderStatus | "expired", { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  created: { label: "Waiting for payment", variant: "default" },
  expired: { label: "Payment window closed", variant: "outline" },
  paid: { label: "Paid", variant: "secondary" },
  cancelled: { label: "Cancelled", variant: "outline" },
  refunded: { label: "Refunded", variant: "destructive" },
};

export const statusKey = (o: { status: string; expired: boolean }) =>
  (o.status === "created" && o.expired ? "expired" : o.status) as OrderStatus | "expired";

/** Invoice numbers hold slashes (INV/2026-27/000001), so their pages use a catch-all route. */
export const documentHref = (number: string) => `/dashboard/invoices/${number.split("/").map(encodeURIComponent).join("/")}`;
