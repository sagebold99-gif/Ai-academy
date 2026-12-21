import type { Metadata } from "next";
import { DEPARTMENT_LABEL, DEPARTMENTS } from "@academy/shared/agents";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { MemoryNote, Superadmin } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { DeleteMemoryForm, SaveMemoryForm } from "./forms";

export const metadata: Metadata = { title: "Agent memory" };

const SCOPES = [
  { value: "team", label: "The whole team" },
  ...DEPARTMENTS.map((d) => ({ value: `dept:${d}`, label: DEPARTMENT_LABEL[d] })),
];
const scopeLabel = (s: string) => SCOPES.find((x) => x.value === s)?.label ?? s;
const noteText = (v: unknown) =>
  v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string" ? (v as { text: string }).text : JSON.stringify(v);

export default async function MemoryPage() {
  await requireRole(["admin"], "/admin/memory");
  const supabase = await createClient();
  const [mem, owner] = await Promise.all([supabase.rpc("ops_admin_memory"), supabase.rpc("ops_superadmin")]);
  if (mem.error || owner.error) throw new Error("Failed to load memory");
  const notes = (mem.data ?? []) as MemoryNote[];
  const canEdit = ((owner.data ?? []) as Superadmin[])[0]?.is_me === true;

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Agent memory</h1>
        <p className="text-sm text-muted-foreground">
          What the agents remember, by who uses it. The Help desk answers from the notes under Student success. Every change keeps a
          version and a history row; agents only add memory when a task finishes, so each note names where it came from.
        </p>
      </div>
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add or change a note</CardTitle>
            <CardDescription>Saving under a name that exists replaces it with a new version.</CardDescription>
          </CardHeader>
          <CardContent>
            <SaveMemoryForm scopes={SCOPES} />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Notes ({notes.length})</CardTitle>
          {!canEdit && <CardDescription>Only the superadmin can change memory.</CardDescription>}
        </CardHeader>
        <CardContent className="flex flex-col divide-y text-sm">
          {notes.length === 0 && <p className="text-muted-foreground">No notes yet. Approving a help reply can save it as one.</p>}
          {notes.map((n) => (
            <div key={`${n.scope}/${n.key}`} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-medium">{n.key}</span>
                <span className="whitespace-pre-wrap">{noteText(n.value)}</span>
                <span className="text-xs text-muted-foreground">
                  {scopeLabel(n.scope)} · version {n.version} · {n.written_by === "owner" ? "written by you" : `from ${n.written_by.replace("agent:", "")}, task ${n.source_task ?? "?"}`}
                  {" · "}{formatDateTime(n.updated_at)}
                </span>
              </div>
              {canEdit && <DeleteMemoryForm scope={n.scope} noteKey={n.key} />}
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
