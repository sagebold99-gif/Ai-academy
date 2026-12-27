import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import type { HelpTicket } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { HelpForm, ReopenForm } from "./forms";

export const metadata: Metadata = { title: "Help" };

const STATUS: Record<HelpTicket["status"], string> = { open: "We're on it", answered: "Answered", closed: "Closed" };

export default async function HelpPage() {
  await requireUser("/dashboard/help");
  const supabase = await createClient();
  const requests = await supabase.rpc("help_my_requests");
  // Before migration 20261228000000 only the older function exists.
  const { data, error } = requests.error ? await supabase.rpc("help_my_tickets") : requests;
  // Before the help desk is set up on this site the function may not exist yet: show the form without a list.
  const tickets = error ? [] : ((data ?? []) as HelpTicket[]);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Help</h1>
        <p className="text-sm text-muted-foreground">
          Ask about your account, a course, a payment or something that doesn&apos;t work. We answer here and by email.
          Our help desk writes replies with AI from your lessons, your own records and our help pages; a person handles payments, results, accounts and anything else.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ask for help</CardTitle>
          <CardDescription>Up to 5 requests a day.</CardDescription>
        </CardHeader>
        <CardContent>
          <HelpForm />
        </CardContent>
      </Card>
      {tickets.map((t) => (
        <Card key={t.id}>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">{t.subject}</CardTitle>
              <Badge variant={t.status === "answered" ? "default" : "secondary"}>{STATUS[t.status]}</Badge>
            </div>
            <CardDescription>Sent {formatDateTime(t.created_at)}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p className="whitespace-pre-wrap text-muted-foreground">{t.body}</p>
            {t.answer && (
              <div className="rounded-md border p-3">
                <p className="text-xs font-medium text-muted-foreground">{t.status === "open" ? "Our reply so far (a person will follow up)" : `Our answer${t.answered_at ? `, ${formatDateTime(t.answered_at)}` : ""}`}</p>
                <p className="mt-1 whitespace-pre-wrap">{t.answer}</p>
              </div>
            )}
            {t.follow_up && <p className="whitespace-pre-wrap text-muted-foreground">You added: {t.follow_up}</p>}
            {t.can_reopen && <ReopenForm ticketId={t.id} />}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
