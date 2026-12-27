"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/action-state";
import { idleState } from "@/lib/action-state";
import { confirmPayment, startPayment } from "./pay-actions";

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayOptions = Record<string, unknown> & { handler: (r: RazorpayResponse) => void };
type CashfreeResult = { error?: unknown; redirect?: boolean; paymentDetails?: unknown };
type CashfreeSdk = { checkout: (o: { paymentSessionId: string; redirectTarget: "_modal" }) => Promise<CashfreeResult> };
declare global {
  interface Window {
    Razorpay?: new (o: RazorpayOptions) => { open: () => void };
    Cashfree?: (o: { mode: "sandbox" | "production" }) => CashfreeSdk;
  }
}

const SCRIPTS = {
  razorpay: "https://checkout.razorpay.com/v1/checkout.js",
  cashfree: "https://sdk.cashfree.com/js/v3/cashfree.js",
} as const;

function loadScript(which: keyof typeof SCRIPTS): Promise<boolean> {
  if (which === "razorpay" ? window.Razorpay : window.Cashfree) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = SCRIPTS[which];
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  Object.entries(o).forEach(([k, v]) => f.set(k, v));
  return f;
};

/** Opens the gateway's payment window for an open order, then confirms the payment on the server. */
export function PayButton({ orderId, label }: { orderId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);

  const failLoad = () => {
    setBusy(false);
    setMsg({ error: true, text: "The payment window didn't load. Check your connection and try again." });
  };

  async function confirm(extra: Record<string, string>) {
    setMsg({ error: false, text: "Confirming your payment…" });
    const c = (await confirmPayment(idleState, fd({ orderId, ...extra }))) as ActionState<{ slug: string | null }>;
    setBusy(false);
    if (c.status === "ok") {
      if (c.data?.slug) router.push(`/learn/${c.data.slug}`);
      else router.refresh();
    } else {
      setMsg({ error: true, text: c.status === "error" ? c.message : "Something went wrong" });
      router.refresh();
    }
  }

  async function pay() {
    setBusy(true);
    setMsg(null);
    const res = (await startPayment(idleState, fd({ orderId }))) as ActionState<Record<string, string | number>>;
    if (res.status !== "ok" || !res.data) {
      setBusy(false);
      setMsg({ error: true, text: res.status === "error" ? res.message : "Something went wrong" });
      return;
    }
    const p = res.data;

    if (p.provider === "cashfree") {
      if (!(await loadScript("cashfree")) || !window.Cashfree) return failLoad();
      const cf = window.Cashfree({ mode: p.mode === "production" ? "production" : "sandbox" });
      const result = await cf.checkout({ paymentSessionId: String(p.session), redirectTarget: "_modal" });
      if (result.redirect) return; // In-app browsers: Cashfree sends the buyer back to the order page itself.
      // A finished attempt: the server asks Cashfree what happened. A closed window leaves the order open.
      if (result.paymentDetails) return confirm({});
      setBusy(false);
      return;
    }

    if (!(await loadScript("razorpay")) || !window.Razorpay) return failLoad();
    const rzp = new window.Razorpay({
      key: p.key, order_id: p.order_id, amount: p.amount, currency: p.currency, name: p.name, description: p.description,
      ...(p.image ? { image: p.image } : {}),
      theme: { color: "#4F46E5" },
      prefill: { name: p.prefill_name, email: p.prefill_email },
      modal: { ondismiss: () => setBusy(false) },
      handler: (r: RazorpayResponse) => void confirm({ ...r }),
    });
    rzp.open();
  }

  return (
    <div className="flex flex-col gap-2">
      <Button onClick={pay} disabled={busy} className="w-fit"><CreditCard /> {busy ? "Opening payment…" : label}</Button>
      {msg && <p role={msg.error ? "alert" : "status"} className={msg.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p>}
    </div>
  );
}
