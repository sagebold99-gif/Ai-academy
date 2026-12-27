import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/dal";
import {
  change, clickRate, parseSearchNumbers, positionText, rowLabel, rowsOf, weekLabel,
  type SearchKind, type SearchNumbers,
} from "@/lib/search-numbers";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Search numbers" };

const TABLES: { kind: SearchKind; title: string; about: string; head: string }[] = [
  { kind: "query", title: "Search words", about: "What people typed. Google leaves out words that very few people searched.", head: "Search" },
  { kind: "page", title: "Pages", about: "Which pages of the site were shown.", head: "Page" },
  { kind: "country", title: "Countries", about: "Where the people searching were.", head: "Country" },
  { kind: "device", title: "Devices", about: "What they searched on.", head: "Device" },
];

function Figure({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div className="rounded-md border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

function Rows({ n, kind, title, about, head }: { n: SearchNumbers } & (typeof TABLES)[number]) {
  const rows = rowsOf(n, kind);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{about}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing for this week.</p>
        ) : (
          <Table>
            <THead>
              <TR><TH>{head}</TH><TH className="text-right">Clicks</TH><TH className="text-right">Shown</TH><TH className="text-right">Position</TH></TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.key}>
                  <TD className="max-w-[18rem] break-words">{rowLabel(kind, r.key)}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(r.clicks)}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(r.impressions)}</TD>
                  <TD className="text-right tabular-nums">{positionText(r.position)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Admin > Search numbers: what Google Search Console reported for the last complete weeks (docs/search-numbers.md).
 * Filled once a week by the search-console workflow. Read-only: nothing on this page changes anything.
 */
export default async function SearchNumbersPage() {
  await requireRole(["admin"], "/admin/search");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("content_admin_search", { _weeks: 8 });
  // The site deploys before the database update is run: say so instead of failing.
  const n = error ? null : parseSearchNumbers(data);
  const newest = n?.weeks[0];
  const before = n?.weeks[1];

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Search numbers</h1>
        <p className="text-sm text-muted-foreground">
          How the site did in Google Search, week by week, as Google Search Console reports it. Read every Thursday for
          the weeks that are complete. Google&apos;s numbers run about three days behind.
        </p>
      </div>

      {!n ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Not ready yet</CardTitle>
            <CardDescription>
              This page needs the database update that came with it. Run the production database update, then open this page again.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          {n.state.last_error && (
            <Card className="border-destructive/40">
              <CardHeader>
                <CardTitle className="text-base">The last read failed</CardTitle>
                <CardDescription>
                  {n.state.last_error}
                  {n.state.last_run_at ? ` (${formatDateTime(n.state.last_run_at)})` : ""}. The numbers below are from the last read that worked.
                </CardDescription>
              </CardHeader>
            </Card>
          )}

          {!newest ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">No numbers yet</CardTitle>
                <CardDescription>
                  {n.state.last_run_at
                    ? "The read ran but Google had no complete week to give yet."
                    : "The weekly read has not run yet. It needs three secrets in GitHub first: the steps are in docs/search-numbers.md in the repository."}
                </CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Week of {weekLabel(newest.week_start)}</CardTitle>
                  <CardDescription>
                    {n.state.last_ok_at ? `Read on ${formatDateTime(n.state.last_ok_at)}. ` : ""}
                    {before ? "The small figures compare with the week before." : "This is the first week on record."}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Figure label="Clicks to the site" value={formatNumber(newest.clicks)} note={change(newest.clicks, before?.clicks)} />
                    <Figure label="Times shown in results" value={formatNumber(newest.impressions)} note={change(newest.impressions, before?.impressions)} />
                    <Figure label="Clicked when shown" value={clickRate(newest.clicks, newest.impressions)} />
                    <Figure label="Average position" value={positionText(newest.position)} note="1 is the top result" />
                  </dl>
                </CardContent>
              </Card>

              <div className="grid gap-6 lg:grid-cols-2">
                {TABLES.map((t) => <Rows key={t.kind} n={n} {...t} />)}
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Week by week</CardTitle>
                  <CardDescription>The last {n.weeks.length === 1 ? "week" : `${n.weeks.length} weeks`}, newest first.</CardDescription>
                </CardHeader>
                <CardContent>
                  <Table>
                    <THead>
                      <TR><TH>Week</TH><TH className="text-right">Clicks</TH><TH className="text-right">Shown</TH><TH className="text-right">Clicked when shown</TH><TH className="text-right">Position</TH></TR>
                    </THead>
                    <TBody>
                      {n.weeks.map((w) => (
                        <TR key={w.week_start}>
                          <TD>{weekLabel(w.week_start)}</TD>
                          <TD className="text-right tabular-nums">{formatNumber(w.clicks)}</TD>
                          <TD className="text-right tabular-nums">{formatNumber(w.impressions)}</TD>
                          <TD className="text-right tabular-nums">{clickRate(w.clicks, w.impressions)}</TD>
                          <TD className="text-right tabular-nums">{positionText(w.position)}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
}
