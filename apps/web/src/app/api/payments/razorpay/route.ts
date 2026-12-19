import { razorpay } from "@/lib/payments/razorpay";
import { serviceDb } from "@/lib/supabase/service";

/**
 * Razorpay webhook (payment.captured / order.paid / refund.processed). Set it up in the Razorpay test dashboard to point at
 * https://<site>/api/payments/razorpay with the same secret as RAZORPAY_WEBHOOK_SECRET.
 * Signature checked on the raw body, each event id recorded once, the payment re-read from Razorpay,
 * and the order fulfilled through the same idempotent function as the checkout return.
 */
export async function POST(req: Request) {
  const db = serviceDb();
  if (!razorpay.isConfigured() || !db) return Response.json({ error: "not configured" }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return Response.json({ error: "too large" }, { status: 413 });
  let event;
  try {
    event = await razorpay.verifyWebhook(raw, req.headers);
  } catch {
    return Response.json({ error: "could not check the payment" }, { status: 502 }); // Razorpay retries
  }
  if (!event) return Response.json({ error: "bad signature" }, { status: 401 });

  const { data: isNew, error: evErr } = await db.rpc("record_payment_event", {
    _provider: "razorpay",
    _event_id: event.eventId.slice(0, 200),
    _event_type: event.kind === "ignored" ? event.type.slice(0, 100) : event.kind,
    _payload:
      event.kind === "captured"
        ? { order_id: event.payment.orderId, payment_id: event.payment.paymentId }
        : event.kind === "refunded"
          ? { payment_id: event.paymentId }
          : {},
  });
  if (evErr) return Response.json({ error: "try again" }, { status: 500 });
  if (!isNew || event.kind === "ignored") return Response.json({ ok: true });

  if (event.kind === "refunded") {
    const { error } = await db.rpc("mark_order_refunded_by_payment", {
      _provider: "razorpay",
      _payment_id: event.paymentId,
      _reason: event.reason,
    });
    // No order paid with it, or the order isn't paid: nothing to change, an admin sees the refund in Razorpay.
    if (error && !["P0002", "22023"].includes(error.code ?? "")) return Response.json({ error: "try again" }, { status: 500 });
    return Response.json({ ok: true, refunded: !error });
  }

  const { error } = await db.rpc("capture_order_payment", {
    _order_id: event.payment.orderId,
    _provider: "razorpay",
    _payment_id: event.payment.paymentId,
    _amount_paise: event.payment.amountPaise,
  });
  // Not found / already paid by another payment / wrong amount won't fix themselves: acknowledge, an admin sees it.
  if (error && !["P0002", "23505", "22023"].includes(error.code ?? "")) {
    return Response.json({ error: "try again" }, { status: 500 });
  }
  return Response.json({ ok: true, captured: !error });
}
