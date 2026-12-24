"use client";
import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { classClock } from "@/lib/lms/live-materials";
import { cn } from "@/lib/utils";

function hm(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
}

/** "Starts in 12 min", "Live for 34 of 60 min" or "Ended 5 min ago", updated every 15 seconds. */
export function ClassClock({ startsAt, duration }: { startsAt: string; duration: number }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the clock only in the browser
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  if (now == null) return null;
  const c = classClock(startsAt, duration, now);
  const left = duration - c.minutes;
  const text =
    c.phase === "before" ? `Starts in ${hm(c.minutes)}` : c.phase === "live" ? `Live: ${hm(c.minutes)} in, ${hm(left)} left` : `Ended ${hm(c.minutes)} ago`;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums",
        c.phase === "live" && left <= 5 ? "border-amber-500 text-amber-700 dark:text-amber-400" : c.phase === "live" ? "border-primary text-primary" : "border-border text-muted-foreground",
      )}
    >
      <Timer className="size-3.5" /> {text}
    </span>
  );
}
