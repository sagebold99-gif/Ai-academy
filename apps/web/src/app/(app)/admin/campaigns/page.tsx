import type { Metadata } from "next";
import Link from "next/link";
import { persona } from "@academy/shared/personas";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/dal";
import {
  campaignDays, campaignStatusBadge, currentTime, istDay, lastDay, occasionCampaignLabel, parseCampaignStats,
  type AdminCampaign, type CampaignOccasion, type CampaignStats,
} from "@/lib/campaign-format";
import { campaignRpc, isMissingFunction } from "@/lib/campaigns";
import type { DeptAgent, Superadmin } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDay, formatINR, formatNumber, plural } from "@/lib/utils";
import { CampaignTermsForm, DeleteOccasionButton, OccasionForm, StopCampaignButton } from "./forms";

export const metadata: Metadata = { title: "Campaigns" };

const AGENT = "campaign-manager";

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** A campaign's numbers: what the offer did, then every sale in its days against the days just before. */
function Numbers({ stats, days, running }: { stats: CampaignStats; days: number; running: boolean }) {
  const span = plural(days, "day");
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm font-medium">{running ? "Numbers so far" : "Numbers"}</p>
        <p className="text-xs text-muted-foreground">
          A visitor counts once a day, and nothing about the person is kept. Money is course fees before GST, from paid orders.
        </p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Figure label="Saw the offer" value={formatNumber(stats.views)} />
        <Figure label="Opened checkout with the code" value={formatNumber(stats.checkouts)} />
        <Figure label="Orders placed with the code" value={formatNumber(stats.orders)} />
        <Figure label={stats.refunded > 0 ? `Paid (${formatNumber(stats.refunded)} more refunded)` : "Paid"} value={formatNumber(stats.paid)} />
        <Figure label="Fees before GST" value={formatINR(stats.revenue_paise)} />
        <Figure label="Discount given" value={formatINR(stats.discount_paise)} />
      </dl>
      <Table>
        <THead>
          <TR><TH>All sales, with or without the code</TH><TH className="text-right">Paid orders</TH><TH className="text-right">Fees before GST</TH></TR>
        </THead>
        <TBody>
          <TR>
            <TD>{running ? `In these ${span}, so far` : `In these ${span}`}</TD>
            <TD className="text-right tabular-nums">{formatNumber(stats.all_paid)}</TD>
            <TD className="text-right tabular-nums">{formatINR(stats.all_revenue_paise)}</TD>
          </TR>
          <TR>
            <TD>In the {span} before</TD>
            <TD className="text-right tabular-nums">{formatNumber(stats.before_paid)}</TD>
            <TD className="text-right tabular-nums">{formatINR(stats.before_revenue_paise)}</TD>
          </TR>
        </TBody>
      </Table>
      {stats.by_course.length > 0 && (
        <Table>
          <THead><TR><TH>Course bought with the code</TH><TH className="text-right">Paid orders</TH><TH className="text-right">Fees before GST</TH></TR></THead>
          <TBody>
            {stats.by_course.map((c) => (
              <TR key={c.title}>
                <TD>{c.title}</TD>
                <TD className="text-right tabular-nums">{formatNumber(c.paid)}</TD>
                <TD className="text-right tabular-nums">{formatINR(c.revenue_paise)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {stats.by_day.length > 0 && (
        <Table>
          <THead>
            <TR><TH>Day</TH><TH className="text-right">Saw the offer</TH><TH className="text-right">Opened checkout</TH><TH className="text-right">Paid</TH></TR>
          </THead>
          <TBody>
            {stats.by_day.map((d) => (
              <TR key={d.day}>
                <TD>{formatDay(d.day, "weekday")}</TD>
                <TD className="text-right tabular-nums">{formatNumber(d.views)}</TD>
                <TD className="text-right tabular-nums">{formatNumber(d.checkouts)}</TD>
                <TD className="text-right tabular-nums">{formatNumber(d.paid)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}

function CampaignCard({ c, now, canEdit }: { c: AdminCampaign; now: number; canEdit: boolean }) {
  const badge = campaignStatusBadge(c, now);
  const first = istDay(c.starts_at);
  const last = lastDay(c.ends_at);
  const days = campaignDays(c.starts_at, c.ends_at);
  const stats = parseCampaignStats(c.stats);
  // Approved and not past its last day (a campaign past it reads "Ended" until the hourly check closes it).
  const running = badge.kind === "upcoming" || badge.kind === "live" || badge.kind === "held";
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">{c.name}</CardTitle>
          <Badge variant={badge.variant}>{badge.label}</Badge>
        </div>
        <CardDescription>
          Code <span className="font-mono text-foreground">{c.code}</span> · {c.percent}% off every paid course ·{" "}
          {first === last ? formatDay(first) : `${formatDay(first)} to ${formatDay(last)}`} ({plural(days, "day")}, India time)
          {c.closed_at && c.status === "stopped" && <> · stopped {formatDate(c.closed_at)}</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <div className="rounded-md border p-3">
          <p className="text-xs font-medium text-muted-foreground">The line across the top of the site</p>
          <p className="mt-1">{c.banner}</p>
        </div>

        {c.status === "proposed" && (
          canEdit ? (
            <div className="flex flex-col gap-3 border-t pt-4">
              <p className="text-muted-foreground">
                You can change the discount or the days before you approve. Saving a change withdraws the drafts that wait on{" "}
                <Link href="/admin/approvals" className="underline">Approvals</Link>, and the agent writes the banner line and the email
                again for the new terms. Approving happens there, not here.
              </p>
              <CampaignTermsForm id={c.id} percent={c.percent} firstDay={first} lastDay={last} />
            </div>
          ) : (
            <p className="text-muted-foreground">
              Nothing starts until the superadmin approves it on <Link href="/admin/approvals" className="underline">Approvals</Link>.
            </p>
          )
        )}

        {badge.kind === "held" && (
          <p className="text-destructive">
            This campaign is inside its days but the offer is not on the site, because its coupon was paused or changed
            on <Link href="/admin/billing" className="underline">Billing</Link>. The code gives whatever that coupon says now.
          </p>
        )}

        {running && canEdit && (
          <div className="flex flex-col gap-2 border-t pt-4">
            <p className="text-muted-foreground">
              Stopping ends the offer now: the code stops working at once, also for people who are on the checkout page, and the line
              comes off the site. Orders already placed keep their price. A stopped campaign can&apos;t be started again.
            </p>
            <StopCampaignButton id={c.id} name={c.name} />
          </div>
        )}

        {badge.kind === "upcoming"
          ? <p className="border-t pt-4 text-muted-foreground">Its numbers show here from its first day.</p>
          : stats && <div className="border-t pt-4"><Numbers stats={stats} days={days} running={running} /></div>}
      </CardContent>
    </Card>
  );
}

export default async function CampaignsPage() {
  await requireRole(["admin"], "/admin/campaigns");
  const supabase = await createClient();
  // The campaign functions come with migration 20270102000000. Until it is on this database the calls fail and the page
  // says so; it never throws for that.
  const [list, calendar, owner, team] = await Promise.all([
    campaignRpc(supabase, "admin_campaigns", {}),
    campaignRpc(supabase, "admin_campaign_occasions", {}),
    supabase.rpc("ops_superadmin"),
    supabase.rpc("ops_admin_agents"),
  ]);
  const failed = list.error ?? calendar.error;
  const missing = isMissingFunction(list.error) || isMissingFunction(calendar.error);
  const campaigns: AdminCampaign[] = list.error ? [] : list.data ?? [];
  const occasions: CampaignOccasion[] = calendar.error ? [] : calendar.data ?? [];
  const sa = owner.error ? null : ((owner.data ?? []) as Superadmin[])[0] ?? null;
  const canEdit = sa?.is_me === true;
  const agent = team.error ? null : ((team.data ?? []) as DeptAgent[]).find((a) => a.key === AGENT) ?? null;
  const who = persona(AGENT);
  const esha = who?.name ?? "Esha";
  const now = currentTime();
  const today = istDay(now);

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Campaigns</h1>
        <p className="mt-2 flex items-center gap-2 text-sm">
          <AgentAvatar agent={AGENT} icon className="size-8" />
          Run by {esha}, AI agent ({who?.role ?? "campaign manager"})
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          {esha} proposes each occasion on the calendar below, up to 14 days ahead, and writes its offer. A discount starts only after
          the superadmin approves it on <Link href="/admin/approvals" className="underline">Approvals</Link>. Every discount is 5 to 10
          percent on course fees, for at most 7 days. Plan: <code>docs/automation/campaigns.md</code>.
        </p>
        {!failed && !canEdit && (
          <p className="mt-2 text-sm text-destructive">
            {sa ? `Only ${sa.full_name ?? sa.email} (the superadmin) can change campaigns and the calendar. You can look.` : "Nobody is the superadmin yet."}{" "}
            <Link href="/admin/team" className="underline">Agent team</Link> shows who it is.
          </p>
        )}
        {!failed && agent && !agent.enabled && (
          <p className="mt-2 text-sm text-destructive">
            {esha} is switched off, so nothing on the calendar is proposed. Switch the Campaign manager on under{" "}
            <Link href="/admin/team" className="underline">Agent team</Link>.
          </p>
        )}
      </div>

      {failed ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            {missing
              ? "The campaigns update isn't on this database yet. Once its migration is applied, campaigns and the calendar show here. Until then the site runs as before, with no offer."
              : "Campaigns can't be loaded right now. Please try again in a minute."}
          </CardContent>
        </Card>
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Campaigns</h2>
            {campaigns.length === 0 ? (
              <Card>
                <CardContent className="py-6 text-sm text-muted-foreground">
                  No campaigns yet. Once an occasion on the calendar is 14 days away or less, {esha} proposes a campaign for it and it shows here.
                </CardContent>
              </Card>
            ) : (
              campaigns.map((c) => <CampaignCard key={c.id} c={c} now={now} canEdit={canEdit} />)
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div>
              <h2 className="text-lg font-semibold">Calendar</h2>
              <p className="text-sm text-muted-foreground">
                The occasions are kept in this list, not in the code. {esha} proposes only the ones that are switched on, each one once, so
                add next year&apos;s dates as a new row.
              </p>
            </div>
            {occasions.length === 0 ? (
              <Card>
                <CardContent className="py-6 text-sm text-muted-foreground">
                  {canEdit
                    ? "The calendar is empty, so nothing will be proposed. Add the first occasion below."
                    : "The calendar is empty, so nothing will be proposed. The superadmin adds occasions here."}
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="flex flex-col divide-y p-5 text-sm">
                  {occasions.map((o) => (
                    <div key={o.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{o.name}</span>
                        <Badge variant={o.is_active ? "secondary" : "outline"}>{o.is_active ? "On" : "Off"}</Badge>
                        <span className="text-xs text-muted-foreground">Campaign: {occasionCampaignLabel(o, today)}</span>
                      </div>
                      <p className="tabular-nums text-muted-foreground">
                        {o.starts_on === o.ends_on ? formatDay(o.starts_on) : `${formatDay(o.starts_on)} to ${formatDay(o.ends_on)}`} · {o.percent}% off
                      </p>
                      {o.note && <p className="whitespace-pre-wrap">{o.note}</p>}
                      {canEdit && (
                        <details>
                          <summary className="cursor-pointer text-muted-foreground">Change or delete</summary>
                          <div className="mt-3 flex flex-col gap-4">
                            {o.campaign_status && (
                              <p className="text-xs text-muted-foreground">
                                A campaign was already made from this occasion. Changing it here does not change that campaign.
                              </p>
                            )}
                            <OccasionForm occasion={o} />
                            <DeleteOccasionButton id={o.id} name={o.name} />
                          </div>
                        </details>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
            {canEdit && (
              <Card className="max-w-2xl">
                <CardHeader>
                  <CardTitle className="text-base">Add an occasion</CardTitle>
                  <CardDescription>
                    The days are the days the offer runs, in India time. Adding one starts nothing: the campaign made from it still waits for your approval.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <OccasionForm />
                </CardContent>
              </Card>
            )}
          </section>
        </>
      )}
    </>
  );
}
