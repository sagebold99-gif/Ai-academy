import "server-only";
import { cashfree } from "./cashfree";
import { razorpay } from "./razorpay";

/**
 * The seam a payment gateway plugs into. The database already does the money logic (prices, GST,
 * coupons, idempotent fulfilment, invoices, refunds); an adapter only talks to the gateway.
 *
 * Adapters: Cashfree (Rishi's pick, 2026-12-23) and Razorpay (test mode only). The first one with its keys set is live.
 *
 * Flow for an adapter:
 *  1. createCheckout: make the gateway order for our order total, then call the service-role RPC
 *     set_order_provider_ref(order, provider, gateway_order_id). Return what the browser needs.
 *  2. The browser pays. The adapter's verifyReturn checks the signature, then the server calls
 *     capture_order_payment(order, provider, payment_id, amount) with the service-role client.
 *  3. The webhook route verifies the signature (verifyWebhook), calls record_payment_event once per
 *     event id, and on a capture calls capture_order_payment too. Both paths are safe to repeat.
 *  4. A full refund made at the gateway is recorded with mark_order_refunded_by_payment (matched on the payment id).
 */
export type CheckoutOrder = {
  orderId: string;
  totalPaise: number;
  currency: "INR";
  courseTitle: string;
  buyerId: string;
  buyerName: string;
  buyerEmail: string;
  /** E.164 from the buyer's profile. Cashfree needs one; Razorpay doesn't. */
  buyerPhone: string | null;
};

export type CheckoutSession = {
  provider: string;
  /** The gateway's own order id, stored with set_order_provider_ref. */
  providerOrderId: string;
  /** Data for the gateway's browser widget. Never contains a secret. */
  clientPayload: Record<string, string | number>;
};

export type VerifiedPayment = { orderId: string; paymentId: string; amountPaise: number };

export type WebhookEvent =
  | { kind: "captured"; eventId: string; payment: VerifiedPayment }
  /** A full refund of the payment that paid an order. Partial refunds are left to an admin. */
  | { kind: "refunded"; eventId: string; paymentId: string; reason: string }
  | { kind: "ignored"; eventId: string; type: string };

export interface PaymentProvider {
  readonly id: string;
  readonly label: string;
  /** True while the adapter is on a sandbox or test key, so no real money moves. */
  readonly testMode: boolean;
  /** True only when every key it needs is set. */
  isConfigured(): boolean;
  /** Makes the gateway order, or rebuilds the browser payload for one already made (existingProviderOrderId). */
  createCheckout(order: CheckoutOrder, existingProviderOrderId?: string | null): Promise<CheckoutSession>;
  verifyReturn(params: Record<string, string>): Promise<VerifiedPayment | null>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<WebhookEvent | null>;
}

/** Registered adapters. Each one stays off until its keys are set. */
const PROVIDERS: PaymentProvider[] = [cashfree, razorpay];

/** The live gateway, or null when online payment is not switched on. */
export function activePaymentProvider(): PaymentProvider | null {
  return PROVIDERS.find((p) => p.isConfigured()) ?? null;
}
