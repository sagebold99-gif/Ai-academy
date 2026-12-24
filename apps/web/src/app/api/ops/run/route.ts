import { handleClock } from "@/lib/ops/clock";

// Text agents answer learners inside this call. 300 seconds is the most Vercel's free plan allows.
export const maxDuration = 300;

/** The operations clock's one entry point: signed requests only (docs/automation/clock-and-health.md). */
export async function POST(req: Request) {
  return handleClock(req);
}
