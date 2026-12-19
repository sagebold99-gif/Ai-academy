/** Shape of affiliate_summary(). */
export type AffiliateSummary = {
  code: string;
  is_active: boolean;
  commission_pct: number;
  hold_days: number;
  attribution_days: number;
  min_payout_paise: number;
  signups: number;
  sales: number;
  on_hold_paise: number;
  available_paise: number;
  paid_paise: number;
  upi_id: string | null;
  open_payout: { id: string; amount_paise: number; status: "requested" | "approved"; requested_at: string } | null;
};

export type ReferralSettings = {
  commission_pct: number;
  hold_days: number;
  attribution_days: number;
  min_payout_paise: number;
  updated_at: string;
};

export const PAYOUT_STATUS: Record<string, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  requested: { label: "Requested", variant: "default" },
  approved: { label: "Approved, being sent", variant: "secondary" },
  paid: { label: "Paid", variant: "outline" },
  rejected: { label: "Rejected", variant: "destructive" },
};

export const COMMISSION_STATUS: Record<string, string> = {
  pending: "Earned",
  reversed: "Refunded",
  paid: "Paid out",
};
