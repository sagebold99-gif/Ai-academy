import "server-only";

/**
 * The seam a payment gateway plugs into. The database already does the money logic (prices, GST,
 * coupons, idempotent fulfilment, invoices, refunds); an adapter only talks to the gateway.
 *
 * Flow for an adapter (Razorpay test mode comes last, per the plan):
 *  1. createCheckout: make the gateway order for our order total, then call the service-role RPC
 *     set_order_provider_ref(order, provider, gateway_order_id). Return what the browser needs.
 *  2. The browser pays. The adapter's verifyReturn checks the signature, then the server calls
 *     capture_order_payment(order, provider, payment_id, amount) with the service-role client.
 *  3. The webhook route verifies the signature (verifyWebhook), calls record_payment_event once per
 *     event id, and on a capture calls capture_order_payment too. Both paths are safe to repeat.
 *  4. A refund made at the gateway is recorded with mark_order_refunded.
 */
export type CheckoutOrder = {
  orderId: string;
  totalPaise: number;
  currency: "INR";
  courseTitle: string;
  buyerName: string;
  buyerEmail: string;
};

export type CheckoutSession = {
  provider: string;
  /** Data for the gateway's browser widget. Never contains a secret. */
  clientPayload: Record<string, string | number>;
};

export type VerifiedPayment = { orderId: string; paymentId: string; amountPaise: number };

export type WebhookEvent =
  | { kind: "captured"; eventId: string; payment: VerifiedPayment }
  | { kind: "refunded"; eventId: string; orderId: string; reason: string }
  | { kind: "ignored"; eventId: string; type: string };

export interface PaymentProvider {
  readonly id: string;
  readonly label: string;
  /** True only when every key it needs is set. */
  isConfigured(): boolean;
  createCheckout(order: CheckoutOrder): Promise<CheckoutSession>;
  verifyReturn(params: Record<string, string>): Promise<VerifiedPayment | null>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<WebhookEvent | null>;
}

/** Registered adapters. Empty until the Razorpay test-mode adapter lands. */
const PROVIDERS: PaymentProvider[] = [];

/** The live gateway, or null when online payment is not switched on. */
export function activePaymentProvider(): PaymentProvider | null {
  return PROVIDERS.find((p) => p.isConfigured()) ?? null;
}
