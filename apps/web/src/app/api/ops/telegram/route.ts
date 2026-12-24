import { handleTelegram } from "@/lib/ops/telegram";
import { serviceDb } from "@/lib/supabase/service";

/** Telegram's webhook: accepted only with the bot's own secret header (docs/automation/approval-desk.md). */
export async function POST(req: Request) {
  return handleTelegram(req, serviceDb());
}
