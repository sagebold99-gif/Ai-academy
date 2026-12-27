// Server code only: it needs node:crypto. Kept apart from src/lib/campaigns.ts (which is "server-only" and reads the
// environment) so the key can be tested on its own (tests/campaigns.test.ts).
import { createHash } from "node:crypto";

/**
 * The one-way key a campaign count is stored under (public.campaign_events.visitor): 32 hex characters made from the
 * visitor's address, browser and the day in India. The same visitor gets the same key all day, so they count once,
 * and a new key the next day, so nobody can be followed from day to day. The salt keeps the key from being matched
 * back to an address by trying every address.
 */
export function visitorKey({ salt, ip, userAgent, day }: { salt: string; ip: string; userAgent: string; day: string }): string {
  return createHash("sha256")
    .update(`${salt}\u0000campaign\u0000${ip.trim().toLowerCase()}\u0000${userAgent.trim().slice(0, 300)}\u0000${day}`)
    .digest("hex")
    .slice(0, 32);
}
