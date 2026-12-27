import "server-only";
import type { ZohoConfig } from "@academy/content/learner-work";

/** The read-only key for the academy's Zoho mailbox, or null while it isn't in Vercel (docs/automation/operations.md). */
export function zohoConfig(): ZohoConfig | null {
  const get = (k: string) => process.env[k]?.trim() || null;
  const clientId = get("ZOHO_CLIENT_ID");
  const clientSecret = get("ZOHO_CLIENT_SECRET");
  const refreshToken = get("ZOHO_REFRESH_TOKEN");
  return clientId && clientSecret && refreshToken ? { clientId, clientSecret, refreshToken, dc: get("ZOHO_DC") ?? "in" } : null;
}
