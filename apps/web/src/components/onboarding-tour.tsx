"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics";
import { TOUR_STEPS, tourKey } from "@/lib/onboarding";

function seen(key: string): boolean {
  try { return localStorage.getItem(key) !== null; } catch { return true; } // no storage: don't nag on every visit
}
function markSeen(key: string, how: "completed" | "skipped") {
  try { localStorage.setItem(key, JSON.stringify({ how, at: new Date().toISOString() })); } catch { /* nothing to keep */ }
}

/**
 * A three-step tour (the course, Ada, progress), shown once per person in this browser. Each step outlines its part
 * of the page (elements marked data-tour="…"); a step whose part isn't on the page just shows its card.
 * Skip, Esc or the close button end it. Fires tour_started, tour_completed and tour_skipped (src/lib/analytics.ts).
 */
export function OnboardingTour({ userId }: { userId: string }) {
  const key = tourKey(userId);
  const [step, setStep] = useState<number | null>(null);
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);

  // Start once the page has settled, only if this person hasn't seen it here.
  useEffect(() => {
    if (seen(key)) return;
    const t = setTimeout(() => {
      setStep(0);
      trackEvent("tour_started", { steps: TOUR_STEPS.length });
    }, 600);
    return () => clearTimeout(t);
  }, [key]);

  // Outline the current step's part of the page and bring it into view.
  useEffect(() => {
    if (step === null) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${TOUR_STEPS[step]!.target}"]`);
    if (!el) return;
    el.setAttribute("data-tour-active", "");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    return () => el.removeAttribute("data-tour-active");
  }, [step]);

  useEffect(() => {
    if (step !== null) cardRef.current?.focus();
  }, [step]);

  const end = useCallback((how: "completed" | "skipped") => {
    markSeen(key, how);
    if (how === "completed") trackEvent("tour_completed");
    else trackEvent("tour_skipped", { at_step: (step ?? 0) + 1 });
    setStep(null);
  }, [key, step]);

  if (step === null) return null;
  const s = TOUR_STEPS[step]!;
  const last = step === TOUR_STEPS.length - 1;

  return (
    <div ref={cardRef} role="dialog" aria-modal="false" aria-labelledby={titleId} tabIndex={-1}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); end("skipped"); } }}
      className="fixed inset-x-3 bottom-20 z-[55] animate-fade-up rounded-2xl border border-primary/30 bg-card p-4 text-card-foreground shadow-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inset-x-auto sm:bottom-6 sm:left-6 sm:w-96 md:left-72 print:hidden">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-primary">Quick tour · {step + 1} of {TOUR_STEPS.length}</p>
          <h2 id={titleId} className="mt-0.5 text-base font-semibold">{s.title}</h2>
        </div>
        <button type="button" onClick={() => end("skipped")} aria-label="Close the tour"
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-4" />
        </button>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{s.body}</p>
      <div className="mt-4 flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => end("skipped")}>Skip tour</Button>
        <div className="flex gap-2">
          {step > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setStep(step - 1)}>Back</Button>}
          <Button type="button" size="sm" onClick={() => (last ? end("completed") : setStep(step + 1))}>{last ? "Done" : "Next"}</Button>
        </div>
      </div>
    </div>
  );
}
