import type { Metadata } from "next";
import Link from "next/link";
import { INBOX_KIND_LABEL, INBOX_KINDS } from "@academy/shared/agents";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { InboxItem } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Inbox" };

/** Only the app's own pages become links. */
const safeHref = (h: string) => (/^\/[a-z0-9/_-]*$/i.test(h) ? h : "/admin");

export default async function InboxPage() {
  await requireRole(["admin"], "/admin/inbox");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ops_admin_inbox");
  if (error) throw new Error("Failed to load the inbox");
  const items = (data ?? []) as InboxItem[];
  const n = new Intl.NumberFormat("en-IN");

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
        <p className="text-sm text-muted-foreground">
          Everything the <Link href="/admin/team" className="underline">agent team</Link> and the academy need from you, in one place.
          Nothing goes out until you approve it.
        </p>
      </div>
      {items.length === 0 && (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">Nothing waits for you right now.</CardContent>
        </Card>
      )}
      {INBOX_KINDS.map((kind) => {
        const rows = items.filter((i) => i.kind === kind);
        if (rows.length === 0) return null;
        return (
          <Card key={kind}>
            <CardHeader>
              <CardTitle className="text-base">{INBOX_KIND_LABEL[kind]}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col divide-y">
              {rows.map((r) => (
                <Link key={r.key} href={safeHref(r.href)} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:underline">
                  <span className="flex flex-col">
                    <span>{r.label}</span>
                    {r.oldest_at && <span className="text-xs text-muted-foreground">Oldest from {formatDateTime(r.oldest_at)}</span>}
                  </span>
                  <span className={kind === "problem" ? "text-lg font-semibold tabular-nums text-destructive" : "text-lg font-semibold tabular-nums"}>
                    {n.format(r.count)}
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>
        );
      })}
    </>
  );
}
