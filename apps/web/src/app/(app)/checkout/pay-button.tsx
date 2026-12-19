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
declare global {
  interface Window { Razorpay?: new (o: RazorpayOptions) => { open: () => void } }
}

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
function loadScript(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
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

/** Opens the Razorpay payment window for an open order, then confirms the payment on the server. */
export function PayButton({ orderId, label }: { orderId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);

  async function pay() {
    setBusy(true);
    setMsg(null);
    const res = (await startPayment(idleState, fd({ orderId }))) as ActionState<Record<string, string | number>>;
    if (res.status !== "ok" || !res.data) {
      setBusy(false);
      setMsg({ error: true, text: res.status === "error" ? res.message : "Something went wrong" });
      return;
    }
    if (!(await loadScript()) || !window.Razorpay) {
      setBusy(false);
      setMsg({ error: true, text: "The payment window didn't load. Check your connection and try again." });
      return;
    }
    const p = res.data;
    const rzp = new window.Razorpay({
      key: p.key, order_id: p.order_id, amount: p.amount, currency: p.currency, name: p.name, description: p.description,
      prefill: { name: p.prefill_name, email: p.prefill_email },
      modal: { ondismiss: () => setBusy(false) },
      handler: async (r: RazorpayResponse) => {
        setMsg({ error: false, text: "Confirming your payment…" });
        const c = (await confirmPayment(idleState, fd({ orderId, ...r }))) as ActionState<{ slug: string | null }>;
        setBusy(false);
        if (c.status === "ok") {
          if (c.data?.slug) router.push(`/learn/${c.data.slug}`);
          else router.refresh();
        } else {
          setMsg({ error: true, text: c.status === "error" ? c.message : "Something went wrong" });
          router.refresh();
        }
      },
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
