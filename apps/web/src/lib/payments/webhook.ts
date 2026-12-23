import "server-only";
import { serviceDb } from "@/lib/supabase/service";
import type { PaymentProvider } from "./provider";

/**
 * Shared webhook handling for every gateway: the adapter checks the signature and re-reads the payment from the
 * gateway's API; here each event id is recorded once with record_payment_event, then the order is fulfilled with
 * capture_order_payment or marked refunded with mark_order_refunded_by_payment. Both are safe to repeat.
 */
export async function handleGatewayWebhook(provider: PaymentProvider, req: Request): Promise<Response> {
  const db = serviceDb();
  if (!provider.isConfigured() || !db) return Response.json({ error: "not configured" }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return Response.json({ error: "too large" }, { status: 413 });
  let event;
  try {
    event = await provider.verifyWebhook(raw, req.headers);
  } catch {
    return Response.json({ error: "could not check the payment" }, { status: 502 }); // the gateway retries
  }
  if (!event) return Response.json({ error: "bad signature" }, { status: 401 });

  const { data: isNew, error: evErr } = await db.rpc("record_payment_event", {
    _provider: provider.id,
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
      _provider: provider.id,
      _payment_id: event.paymentId,
      _reason: event.reason,
    });
    // No order paid with it, or the order isn't paid: nothing to change, an admin sees the refund in the gateway's dashboard.
    if (error && !["P0002", "22023"].includes(error.code ?? "")) return Response.json({ error: "try again" }, { status: 500 });
    return Response.json({ ok: true, refunded: !error });
  }

  const { error } = await db.rpc("capture_order_payment", {
    _order_id: event.payment.orderId,
    _provider: provider.id,
    _payment_id: event.payment.paymentId,
    _amount_paise: event.payment.amountPaise,
  });
  // Not found / already paid by another payment / wrong amount won't fix themselves: acknowledge, an admin sees it.
  if (error && !["P0002", "23505", "22023"].includes(error.code ?? "")) {
    return Response.json({ error: "try again" }, { status: 500 });
  }
  return Response.json({ ok: true, captured: !error });
}
