import Link from "next/link";
import { CampaignStrip } from "@/components/campaign-strip";
import { getActiveCampaign } from "@/lib/campaigns";

/**
 * The offer strip above the site header while an occasion campaign is on (docs/automation/campaigns.md). The line is
 * the one the superadmin approved; it is written on the server, and nothing at all is rendered when no campaign is on
 * or the campaigns update isn't on the database yet.
 */
export async function CampaignBanner() {
  const campaign = await getActiveCampaign();
  if (!campaign) return null;
  return (
    <CampaignStrip id={campaign.id} endsAt={campaign.ends_at}>
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-center text-sm sm:px-6">
        <p>{campaign.banner}</p>
        <Link href="/courses" className="font-medium underline underline-offset-4 hover:no-underline">See courses</Link>
      </div>
    </CampaignStrip>
  );
}
