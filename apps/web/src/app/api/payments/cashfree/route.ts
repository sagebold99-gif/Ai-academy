import { cashfree } from "@/lib/payments/cashfree";
import { handleGatewayWebhook } from "@/lib/payments/webhook";

/**
 * Cashfree webhook (PAYMENT_SUCCESS_WEBHOOK / REFUND_STATUS_WEBHOOK). In the Cashfree dashboard, Developers → Webhooks,
 * add https://<site>/api/payments/cashfree for Payments and Refunds. Cashfree signs each call with the client secret
 * (x-webhook-signature over x-webhook-timestamp + raw body); the payment is then re-read from Cashfree's API and the
 * order fulfilled through the same idempotent function as the checkout return.
 */
export async function POST(req: Request) {
  return handleGatewayWebhook(cashfree, req);
}
