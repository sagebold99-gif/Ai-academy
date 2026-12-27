import { z } from "zod";
import { getActiveCampaign, trackCampaign } from "@/lib/campaigns";
import { clientIp, hitKeyed, limitKey } from "@/lib/limits";

// The offer strip (components/campaign-strip.tsx) calls this once per browser tab while a campaign is on, so
// Admin > Campaigns can say how many visitors saw the offer. No sign-in lookup and no cookies; the answer is always
// an empty 204, also for bad input, so the call tells a caller nothing. The count itself is one row per visitor key,
// day and kind (lib/campaigns.ts, trackCampaign), and the database caps a campaign's rows per day.

const bodySchema = z.object({ id: z.uuid(), course: z.uuid().optional() });

/** One address can count at most this many views an hour, whatever browser it says it is. Fails open. */
const VIEWS_PER_IP = { max: 30, windowSeconds: 3600 };

const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  try {
    if (Number(req.headers.get("content-length") ?? 0) > 1000) return done();
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return done();
    // Only the campaign that is on now can be counted (a cached read, shared with the strip itself).
    const campaign = await getActiveCampaign();
    if (!campaign || campaign.id !== parsed.data.id.toLowerCase()) return done();
    const ip = await clientIp();
    if (ip && (await hitKeyed("campaign.view", limitKey("ip", ip), VIEWS_PER_IP)) > 0) return done();
    await trackCampaign("view", campaign.id, parsed.data.course ?? null);
  } catch {
    // Counting never fails loudly.
  }
  return done();
}
