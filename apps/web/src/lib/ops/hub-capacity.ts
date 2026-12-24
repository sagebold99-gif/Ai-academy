import type { HubCapacityRow, HubCapacitySnapshot } from "@/lib/database.types";

/**
 * The worker's latest LLM hub capacity check, as Admin > Agent team shows it next to the model budget
 * (docs/automation/agents-24x7.md, "Capacity check"). Pure: no database, no request.
 */

/** A provider counts as near its limit at this share of its free daily limit (the hub's own warning level). */
export const NEAR_SHARE = 0.8;

export type ProviderNear = { name: string; used: string; credit: boolean };

/** Providers at 80% or more of today's free limit, or with no requests left. */
export function providersNear(snapshot: HubCapacitySnapshot): ProviderNear[] {
  return (snapshot.providers ?? [])
    .filter((p) => (typeof p.used_share === "number" && p.used_share >= NEAR_SHARE) || (typeof p.requests_left === "number" && p.requests_left <= 0))
    .map((p) => ({
      name: `${p.provider} ${p.model}`.slice(0, 120),
      used: typeof p.used_share === "number" ? `${Math.round(p.used_share * 100)}% used` : "no requests left",
      credit: p.paid_from === "credit",
    }));
}

/** The check to show: none when there is none, or it is over a day old. */
export function freshCapacity(rows: HubCapacityRow[] | null | undefined, now: Date = new Date()): HubCapacityRow | null {
  const row = rows?.[0];
  if (!row) return null;
  const at = Date.parse(row.fetched_at);
  if (!Number.isFinite(at) || now.getTime() - at > 24 * 3_600_000) return null;
  return row;
}
