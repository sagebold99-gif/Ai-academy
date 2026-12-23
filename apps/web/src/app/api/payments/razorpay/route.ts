import { handleGatewayWebhook } from "@/lib/payments/webhook";
import { razorpay } from "@/lib/payments/razorpay";

/**
 * Razorpay webhook (payment.captured / order.paid / refund.processed). Set it up in the Razorpay test dashboard to point at
 * https://<site>/api/payments/razorpay with the same secret as RAZORPAY_WEBHOOK_SECRET.
 * Signature checked on the raw body, each event id recorded once, the payment re-read from Razorpay,
 * and the order fulfilled through the same idempotent function as the checkout return.
 */
export async function POST(req: Request) {
  return handleGatewayWebhook(razorpay, req);
}
