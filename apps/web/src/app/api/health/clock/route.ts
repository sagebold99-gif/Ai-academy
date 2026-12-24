import { connection } from "next/server";
import { serviceDb } from "@/lib/supabase/service";

/**
 * For an outside uptime monitor: 200 while the operations clock ticks, 503 when it has been silent for 15 minutes.
 * This is what notices when the watchdog itself stops. Public like /api/health; it says ok or not and nothing else.
 */
export async function GET() {
  await connection();
  const db = serviceDb();
  const ok = db ? (await db.rpc("ops_svc_clock_ok")).data === true : false;
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
