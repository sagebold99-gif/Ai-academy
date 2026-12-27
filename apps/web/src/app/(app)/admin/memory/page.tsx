import type { Metadata } from "next";
import { ChevronDown } from "lucide-react";
import { DEPARTMENT_LABEL, DEPARTMENTS } from "@academy/shared/agents";
import { persona, personaLabel } from "@academy/shared/personas";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { MetaCard, MetaList, type Meta } from "@/components/ui/meta-card";
import { requireRole } from "@/lib/auth/dal";
import type { MemoryNote, Superadmin } from "@/lib/database.types";
import { courseId, groupNotes, noteContent } from "@/lib/ops/memory-view";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { DeleteMemoryForm, SaveMemoryForm } from "./forms";

export const metadata: Metadata = { title: "Agent memory" };

const SCOPES = [
  { value: "team", label: "The whole team" },
  ...DEPARTMENTS.map((d) => ({ value: `dept:${d}`, label: DEPARTMENT_LABEL[d] })),
];

function NoteCard({ note, courseTitle, canEdit }: { note: MemoryNote; courseTitle: string | null; canEdit: boolean }) {
  const content = noteContent(note.value);
  const agent = note.written_by.startsWith("agent:") ? note.written_by.slice("agent:".length) : null;
  const title = courseTitle ?? (content.kind === "text" && content.question ? content.question : note.key);
  const meta: Meta[] = [
    ...(title !== note.key ? [{ label: "Saved as", value: note.key }] : []),
    { label: content.kind === "review" ? "Checked by" : "Written by", value: agent ? personaLabel(agent, agent) : canEdit ? "You" : "The superadmin" },
    ...(note.source_task !== null ? [{ label: "From task", value: note.source_task }] : []),
    { label: "Version", value: note.version },
    { label: content.kind === "review" ? "Checked on" : "Last changed", value: formatDateTime(note.updated_at) },
    ...(content.kind === "review" && content.published !== null
      ? [{ label: "Course then", value: content.published ? "Published" : "Draft" }] : []),
    ...(content.kind === "review" && content.courseUpdatedAt
      ? [{ label: "Course last edited", value: formatDateTime(content.courseUpdatedAt) }] : []),
  ];
  return (
    <MetaCard
      title={title}
      icon={agent && persona(agent) ? <AgentAvatar agent={agent} icon className="size-9" /> : undefined}
      badge={content.kind === "review" && (
        <Badge variant={content.passed ? "secondary" : "destructive"}>
          {content.passed ? "Passed" : content.findings.length > 0 ? `${content.findings.length} to fix` : "Not passed"}
        </Badge>
      )}
      meta={meta}
      actions={canEdit && <DeleteMemoryForm scope={note.scope} noteKey={note.key} title={title} />}
    >
      {content.kind === "text" && <p className="text-sm whitespace-pre-wrap break-words">{content.text}</p>}
      {content.kind === "fields" && <MetaList items={content.fields} />}
      {content.kind === "review" && content.findings.length > 0 && (
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          {content.findings.map((f, i) => <li key={i} className="break-words">{f}</li>)}
        </ul>
      )}
      {content.kind === "review" && content.findings.length === 0 && (
        <p className="text-sm text-muted-foreground">{content.passed ? "The review found nothing to fix." : "The review didn't say what to fix."}</p>
      )}
    </MetaCard>
  );
}

export default async function MemoryPage() {
  await requireRole(["admin"], "/admin/memory");
  const supabase = await createClient();
  const [mem, owner] = await Promise.all([supabase.rpc("ops_admin_memory"), supabase.rpc("ops_superadmin")]);
  if (mem.error || owner.error) throw new Error("Failed to load memory");
  const notes = (mem.data ?? []) as MemoryNote[];
  const canEdit = ((owner.data ?? []) as Superadmin[])[0]?.is_me === true;
  const groups = groupNotes(notes, (key) => `Only ${personaLabel(key, key)}`);

  // Course notes carry the course's id; the title is what a person knows it by. Without titles the page still works.
  const ids = [...new Set(notes.flatMap((n) => courseId(n.scope) ?? []))];
  const courses = ids.length > 0 ? await supabase.from("courses").select("id, title").in("id", ids) : null;
  const titles = new Map((courses?.data ?? []).map((c) => [c.id, c.title]));
  const courseTitle = (scope: string) => {
    const id = courseId(scope);
    return id === null ? null : titles.get(id) ?? `Course ${id}`;
  };

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Agent memory</h1>
        <p className="text-sm text-muted-foreground">
          What the agents remember, by who uses it. The Help desk answers from the notes under Student success. Every change keeps a
          version and a history row; agents only add memory when a task finishes, so each note names where it came from.
        </p>
        {!canEdit && <p className="mt-2 text-sm text-muted-foreground">Only the superadmin can change memory.</p>}
      </div>

      {canEdit && (
        <Card>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden">
              <span>
                <span className="block font-semibold">Add or change a note</span>
                <span className="block text-sm text-muted-foreground">Saving under a name that exists replaces it with a new version.</span>
              </span>
              <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <CardContent className="pt-1">
              <SaveMemoryForm scopes={SCOPES} />
            </CardContent>
          </details>
        </Card>
      )}

      {notes.length === 0 && (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">No notes yet. Approving a help reply can save it as one.</CardContent>
        </Card>
      )}

      {groups.length > 1 && (
        <nav aria-label="Jump to notes" className="flex flex-wrap gap-2 text-sm">
          {groups.map((g) => (
            <a key={g.id} href={`#${g.id}`} className="rounded-full border border-border bg-card px-3 py-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {g.label} <span className="tabular-nums text-muted-foreground">{g.notes.length}</span>
            </a>
          ))}
        </nav>
      )}

      {groups.map((g) => (
        <section key={g.id} id={g.id} aria-labelledby={`${g.id}-title`} className="flex scroll-mt-20 flex-col gap-3">
          <h2 id={`${g.id}-title`} className="text-lg font-semibold tracking-tight">{g.label}</h2>
          <ul className="grid gap-4 lg:grid-cols-2">
            {g.notes.map((n) => (
              <li key={`${n.scope}/${n.key}`} className="min-w-0">
                <NoteCard note={n} courseTitle={courseTitle(n.scope)} canEdit={canEdit} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
