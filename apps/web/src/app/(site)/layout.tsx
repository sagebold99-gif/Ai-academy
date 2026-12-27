import { CampaignBanner } from "@/components/campaign-banner";
import { SiteFooter, SiteHeader } from "@/components/site-header";

export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-1 flex-col">
      {/* The offer strip while an occasion campaign is on; nothing otherwise. Cached, so these pages stay prerendered. */}
      <CampaignBanner />
      <SiteHeader />
      <main className="flex flex-1 flex-col">{children}</main>
      <SiteFooter />
    </div>
  );
}
