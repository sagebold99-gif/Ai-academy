import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { AdminHelpTicket, HelpStatusFilter } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { helpStatusQuerySchema } from "@/lib/validation/ops";
import { TicketForms } from "./forms";

export const metadata: Metadata = { title: "Help requests" };

const TABS: { key: HelpStatusFilter; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "answered", label: "Answered" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];
const STATUS: Record<AdminHelpTicket["status"], string> = { open: "Open", answered: "Answered", closed: "Closed" };

export default async function HelpRequestsPage({ searchParams }: PageProps<"/admin/help">) {
  await requireRole(["admin"], "/admin/help");
  const { status } = helpStatusQuerySchema.parse(await searchParams);
  const supabase = await createClient();
  const requests = await supabase.rpc("help_admin_requests", { _status: status, _limit: 100 });
  // Before migration 20261228000000 only the older function exists.
  const { data, error } = requests.error ? await supabase.rpc("help_admin_tickets", { _status: status, _limit: 100 }) : requests;
  if (error) throw new Error("Failed to load help requests");
  const tickets = (data ?? []) as AdminHelpTicket[];

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Help requests</h1>
        <p className="text-sm text-muted-foreground">
          Requests from the Help page. Your answer shows on the person&apos;s help page and is emailed to them. Answering or closing
          a request stops any agent work on it.
        </p>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "open" ? "/admin/help" : `/admin/help?status=${t.key}`}
            className={t.key === status ? "rounded-md bg-accent px-3 py-1 font-medium" : "rounded-md px-3 py-1 text-muted-foreground hover:bg-accent/50"}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {tickets.length === 0 && (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            {status === "open" ? "No help requests are waiting." : "Nothing here."}
          </CardContent>
        </Card>
      )}
      {tickets.map((t) => (
        <Card key={t.id}>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <CardTitle className="text-base">{t.subject}</CardTitle>
              <Badge variant={t.status === "open" ? "default" : "secondary"}>{STATUS[t.status]}</Badge>
            </div>
            <CardDescription>
              {t.full_name ? `${t.full_name} · ` : ""}{t.email ?? "unknown user"} · {formatDateTime(t.created_at)}
              {t.category ? ` · ${t.category}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <p className="whitespace-pre-wrap">{t.body}</p>
            {t.answer && (
              <div className="rounded-md border bg-muted/40 p-3">
                <p className="text-xs font-medium text-muted-foreground">{t.reopened_at && t.status === "open" ? "This answer didn't help. Write a new one below." : t.status === "open" ? "Holding reply sent. Answer it below when you can." : `Answer${t.answered_at ? `, ${formatDateTime(t.answered_at)}` : ""}`}</p>
                <p className="mt-1 whitespace-pre-wrap">{t.answer}</p>
              </div>
            )}
            {t.follow_up && <p className="whitespace-pre-wrap"><span className="font-medium">They added:</span> {t.follow_up}</p>}
            {t.status !== "closed" && <TicketForms ticketId={t.id} open={t.status === "open"} />}
          </CardContent>
        </Card>
      ))}
    </>
  );
}
