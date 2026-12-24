import type { Metadata } from "next";
import Link from "next/link";
import { Field, FormShell, IsoDateTimeInput, LocalTime, TzField } from "@/components/form-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { requireRole } from "@/lib/auth/dal";
import type { AdminSessionRequest, SessionStatus, SessionStatusFilter } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { SESSION_LABEL, sessionStatusQuerySchema } from "@/lib/validation/support";
import { updateSession } from "./actions";

export const metadata: Metadata = { title: "1:1 session requests" };

const TABS: { key: SessionStatusFilter; label: string }[] = [
  { key: "requested", label: "To schedule" },
  { key: "scheduled", label: "Booked" },
  { key: "done", label: "Done" },
  { key: "declined", label: "Declined" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" },
];
const STATUS: Record<SessionStatus, string> = { requested: "To schedule", scheduled: "Booked", done: "Done", declined: "Declined", cancelled: "Cancelled" };

export default async function SessionRequestsPage({ searchParams }: PageProps<"/admin/sessions">) {
  await requireRole(["admin"], "/admin/sessions");
  const { status } = sessionStatusQuerySchema.parse(await searchParams);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("session_admin_list", { _status: status, _limit: 200 });
  const missing = error?.code === "PGRST202";
  if (error && !missing) throw new Error("Failed to load session requests");
  const rows = (data ?? []) as AdminSessionRequest[];

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">1:1 session requests</h1>
        <p className="text-sm text-muted-foreground">
          Learners on paid courses ask for a capstone review, mock interview, resume review, career chat or doubt session.
          Booking or declining shows on their 1:1 sessions page and queues an email to them.
        </p>
      </div>
      {missing && (
        <Card><CardContent className="py-6 text-sm text-muted-foreground">
          This needs the database update 20261224700000_learner_support.sql. Run the db-migrate-prod workflow to add it.
        </CardContent></Card>
      )}
      <div className="flex flex-wrap gap-2 text-sm">
        {TABS.map((t) => (
          <Link key={t.key} href={t.key === "requested" ? "/admin/sessions" : `/admin/sessions?status=${t.key}`}
            className={t.key === status ? "rounded-md bg-accent px-3 py-1 font-medium" : "rounded-md px-3 py-1 text-muted-foreground hover:bg-accent/50"}>
            {t.label}
          </Link>
        ))}
      </div>
      {!missing && rows.length === 0 && <Card><CardContent className="py-6 text-sm text-muted-foreground">Nothing here.</CardContent></Card>}
      {rows.map((r) => (
        <Card key={r.id}>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <CardTitle className="text-base">{SESSION_LABEL[r.kind]}{r.course_title ? ` · ${r.course_title}` : ""}</CardTitle>
              <Badge variant={r.status === "requested" ? "default" : "secondary"}>{STATUS[r.status]}</Badge>
            </div>
            <CardDescription>
              {r.full_name ? `${r.full_name} · ` : ""}{r.email} · asked <LocalTime iso={r.created_at} />
              {r.scheduled_at ? <> · booked for <LocalTime iso={r.scheduled_at} /></> : null}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <p className="whitespace-pre-wrap">{r.note}</p>
            {r.preferred_times && <p className="text-muted-foreground">Suggested times: {r.preferred_times}</p>}
            {(r.status === "requested" || r.status === "scheduled") && (
              <FormShell action={updateSession} submitLabel="Save" className="grid gap-4 sm:grid-cols-2">
                <input type="hidden" name="requestId" value={r.id} />
                <TzField />
                <Field id={`status-${r.id}`} name="status" label="Decision">
                  <NativeSelect id={`status-${r.id}`} name="status" defaultValue={r.status === "scheduled" ? "done" : "scheduled"}>
                    <option value="scheduled">Book (or move) the session</option>
                    <option value="done">Mark done</option>
                    <option value="declined">Decline</option>
                  </NativeSelect>
                </Field>
                <Field id={`when-${r.id}`} name="scheduled_local" label="Date and time" hint="Needed to book">
                  <IsoDateTimeInput id={`when-${r.id}`} name="scheduled_local" iso={r.scheduled_at} />
                </Field>
                <Field id={`url-${r.id}`} name="meeting_url" label="Joining link" hint="Google Meet, Zoom or Jitsi; starts with https://" className="sm:col-span-2">
                  <Input id={`url-${r.id}`} name="meeting_url" type="url" maxLength={500} defaultValue={r.meeting_url ?? ""} />
                </Field>
                <Field id={`note-${r.id}`} name="staff_note" label="Note to the learner (optional)" className="sm:col-span-2">
                  <Textarea id={`note-${r.id}`} name="staff_note" maxLength={1000} defaultValue={r.staff_note ?? ""} />
                </Field>
              </FormShell>
            )}
            {r.staff_note && r.status !== "requested" && r.status !== "scheduled" && (
              <p className="rounded-md bg-muted/40 p-3 whitespace-pre-wrap">{r.staff_note}</p>
            )}
          </CardContent>
        </Card>
      ))}
    </>
  );
}
