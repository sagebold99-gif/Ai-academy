import { safeRunError } from "@academy/shared/agents";
import { zohoMail, type IncomingMail, type ZohoConfig } from "./zoho.js";

/** The database's side of the mailbox (ops.mail_turn, mail_new, mail_receive, mail_result). */
export interface MailRepo {
  /** Null when it is switched off, stopped, not due yet, or the migration isn't there. */
  turn(): Promise<{ since: string } | null>;
  unseen(ids: string[]): Promise<string[]>;
  receive(mail: IncomingMail): Promise<string>;
  result(ok: boolean, error: string | null): Promise<void>;
}

/** Zoho allows 30 requests a minute; each mail takes two. */
const PER_TURN = 8;

/**
 * Looks in the mailbox, if it is due, and turns each new mail into work. The oldest first, so nobody is passed over.
 * Logs counts only.
 */
export async function runMailIntake(opts: { repo: MailRepo; zoho: ZohoConfig | null; log: (m: string) => void }): Promise<Record<string, number>> {
  const { repo, zoho, log } = opts;
  const counts: Record<string, number> = {};
  const turn = await repo.turn();
  if (!turn) return counts;
  if (!zoho) {
    await repo.result(false, "The mailbox key is not in Vercel yet (ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN).");
    return counts;
  }
  try {
    const box = zohoMail(zoho);
    const mails = await box.recent(new Date(turn.since));
    const fresh = new Set(mails.length ? await repo.unseen(mails.map((m) => m.messageId)) : []);
    const todo = mails.filter((m) => fresh.has(m.messageId)).sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime()).slice(0, PER_TURN);
    for (const m of todo) {
      const outcome = await repo.receive(await box.open(m));
      counts[outcome] = (counts[outcome] ?? 0) + 1;
    }
    await repo.result(true, null);
    log(`mailbox: ${todo.length} new (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing"})`);
  } catch (e) {
    await repo.result(false, safeRunError(e));
    log(`mailbox: ${safeRunError(e)}`);
  }
  return counts;
}
