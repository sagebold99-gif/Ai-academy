import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, ExternalLink, Eye, EyeOff, GraduationCap, MonitorPlay } from "lucide-react";
import { ActionButton } from "@/components/action-form";
import { AutosaveTextarea } from "@/components/autosave";
import { NotesEditor } from "@/components/builder/notes-editor";
import { Field, FormShell, IsoDateTimeInput, LocalTime, TzField } from "@/components/form-shell";
import { MaterialUpload } from "@/components/live/material-upload";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth/dal";
import { getLiveLinks, PROVIDER_LABEL } from "@/lib/lms/live";
import { formatBytes, KIND_LABEL, MATERIAL_KINDS } from "@/lib/lms/live-materials";
import { getClass, getLiveRoom } from "@/lib/lms/live-room";
import { LIVE_PROVIDERS } from "@/lib/validation/builder";
import {
  addLiveMaterialFile,
  addLiveMaterialLink,
  deleteLiveMaterial,
  moveLiveMaterial,
  saveLiveClassPrep,
  setLiveMaterialAudience,
  updateLiveSession,
} from "@/app/(app)/instructor/actions";

/** Where a class's pages live: the course's Live sessions tab, or its batch. */
export type ClassPlace = { base: string; back: { href: string; label: string } };

/**
 * Preparing one class: plan, notes, starter code and materials. The page that shows it checks who may open the class
 * first; the database checks every save again (can_teach_class). `editing` opens the class details form.
 */
export async function ClassPlan({ courseId, sessionId, base, back, editing = false }: ClassPlace & { courseId: string; sessionId: string; editing?: boolean }) {
  const [user, cls] = await Promise.all([requireUser(), getClass(sessionId, courseId)]);
  if (!cls) notFound();
  const [room, links] = await Promise.all([getLiveRoom(cls.id), getLiveLinks(cls.id)]);
  if (!room) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link href={back.href} className="mb-2 flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> {back.label}
          </Link>
          <h2 className="text-xl font-semibold tracking-tight">{cls.title}</h2>
          <p className="text-sm text-muted-foreground">
            <LocalTime iso={cls.starts_at} /> · {cls.duration_minutes} min · {PROVIDER_LABEL[cls.provider] ?? cls.provider}
            {cls.status === "cancelled" ? " · cancelled" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`${base}/${cls.id}/teach`} className={buttonVariants()}>
            <MonitorPlay /> Start teaching
          </Link>
          <Link href={`/instructor/preview/${cls.id}`} target="_blank" className={buttonVariants({ variant: "outline" })}>
            <Eye /> View as learner
          </Link>
          {links?.join_url && (
            <a href={links.join_url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline" })}>
              Meeting link <ExternalLink />
            </a>
          )}
        </div>
      </div>

      <Panel title="Class details" hint="Change the title, time, length, meeting link or agenda. Notes and files stay." open={editing}>
        <FormShell action={updateLiveSession} submitLabel="Save changes" className="grid gap-5 sm:grid-cols-2">
          <input type="hidden" name="sessionId" value={cls.id} />
          <TzField />
          <Field id="class-title" name="title" label="Title" className="sm:col-span-2"><Input id="class-title" name="title" required minLength={3} maxLength={160} defaultValue={cls.title} /></Field>
          <Field id="class-starts_at" name="starts_at" label="Starts at (your local time)"><IsoDateTimeInput id="class-starts_at" name="starts_at" iso={cls.starts_at} required /></Field>
          <Field id="class-duration_minutes" name="duration_minutes" label="Length in minutes"><Input id="class-duration_minutes" name="duration_minutes" type="number" min={5} max={600} required defaultValue={cls.duration_minutes} /></Field>
          <Field id="class-provider" name="provider" label="Meeting app">
            <NativeSelect id="class-provider" name="provider" defaultValue={cls.provider}>
              {LIVE_PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>)}
            </NativeSelect>
          </Field>
          <Field id="class-join_url" name="join_url" label="Meeting link"><Input id="class-join_url" name="join_url" type="url" required pattern="https://.*" maxLength={500} defaultValue={links?.join_url ?? ""} placeholder="https://meet.google.com/…" /></Field>
          <Field id="class-description" name="description" label="Agenda (optional)" className="sm:col-span-2"><Textarea id="class-description" name="description" maxLength={2000} className="min-h-16" defaultValue={cls.description ?? ""} /></Field>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Learners see the new details on their course page, and reminders use the new time. The site doesn&apos;t email
            them about the change itself. Who can join is set when the class is scheduled.
          </p>
        </FormShell>
      </Panel>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Class plan</CardTitle>
          <CardDescription>
            Speaker notes are only for you and other course instructors. Class notes and starter code are what learners see
            on their class page. Notes use Markdown.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FormShell action={saveLiveClassPrep} submitLabel="Save class plan" className="grid gap-5">
            <input type="hidden" name="sessionId" value={cls.id} />
            <Field name="topic" label="Topic">
              <Input id="topic" name="topic" maxLength={200} defaultValue={cls.topic ?? ""} placeholder="Retrieval evaluation: recall@k and faithfulness" />
            </Field>
            <Field name="speaker_notes_md" label="Speaker notes (only instructors)" hint="Your talking points, timings and reminders. Shown beside the slides when you teach.">
              <AutosaveTextarea id="speaker_notes_md" name="speaker_notes_md" maxLength={50000} className="min-h-48 font-mono text-[13px]" defaultValue={room.speaker_notes_md ?? ""}
                draft={{ userId: user.id, page: `/instructor/live/${cls.id}`, field: "speaker_notes_md" }}
                placeholder={"## 0:00 Welcome (5 min)\n- Recap last week\n\n## 0:05 Demo\n- Run cell 3 live, pause for questions"} />
            </Field>
            <Field name="learner_notes_md" label="Class notes for learners" hint="Pre-reading, key ideas, links. Learners see this on their class page.">
              <NotesEditor id="learner_notes_md" name="learner_notes_md" maxLength={50000} className="min-h-32 font-mono text-[13px]" defaultValue={room.learner_notes_md ?? ""}
                draft={{ userId: user.id, page: `/instructor/live/${cls.id}`, field: "learner_notes_md" }} />
            </Field>
            <Field name="starter_code" label="Starter code (Python)" hint="Loads in the in-browser code runner for you and your learners. Runs in the browser, nothing is installed.">
              <Textarea id="starter_code" name="starter_code" maxLength={20000} spellCheck={false} className="min-h-32 font-mono text-[13px]" defaultValue={room.starter_code ?? ""}
                placeholder={"import numpy as np\nprint(np.arange(5) ** 2)"} />
            </Field>
          </FormShell>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Deck, notebooks and other materials</CardTitle>
          <CardDescription>
            Google Slides, Docs and Drive files and Canva designs show inside the class page. GitHub notebooks open and run
            in the page and in Colab. Uploaded .ipynb files run in the page, and PDF, PowerPoint and Word files show in it. Colab links open in a new tab, because Colab
            can&apos;t be shown inside other sites.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {room.materials.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing added yet.</p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {room.materials.map((m, i) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {m.title}
                      <Badge variant="outline">{KIND_LABEL[m.kind]}</Badge>
                      {m.audience === "instructor" ? <Badge variant="secondary">Only instructors</Badge> : <Badge>Learners see it</Badge>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {m.storage_path ? `${m.file_name ?? "File"} · ${formatBytes(m.size_bytes)}` : m.url}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {(m.signed_url || m.url) && (
                      <a href={m.signed_url ?? m.url ?? undefined} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                        Open <ExternalLink className="size-3.5" />
                      </a>
                    )}
                    <ActionButton action={moveLiveMaterial} fields={{ materialId: m.id, direction: "up" }} variant="ghost" size="sm" buttonClassName={i === 0 ? "invisible" : ""}>
                      <ArrowUp /><span className="sr-only">Move up</span>
                    </ActionButton>
                    <ActionButton action={moveLiveMaterial} fields={{ materialId: m.id, direction: "down" }} variant="ghost" size="sm" buttonClassName={i === room.materials.length - 1 ? "invisible" : ""}>
                      <ArrowDown /><span className="sr-only">Move down</span>
                    </ActionButton>
                    <ActionButton action={setLiveMaterialAudience} fields={{ materialId: m.id, audience: m.audience === "learners" ? "instructor" : "learners" }} variant="outline" size="sm">
                      {m.audience === "learners" ? <><EyeOff /> Hide from learners</> : <><Eye /> Show to learners</>}
                    </ActionButton>
                    <ActionButton action={deleteLiveMaterial} fields={{ materialId: m.id }} variant="ghost" size="sm" pendingText="Removing…" confirm={`Remove "${m.title}" from this class?`}>
                      Remove
                    </ActionButton>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">Add a link</p>
            <FormShell action={addLiveMaterialLink} submitLabel="Add link" resetOnOk className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="sessionId" value={cls.id} />
              <Field name="url" label="Link" className="sm:col-span-2">
                <Input id="url" name="url" type="url" required pattern="https://.*" maxLength={1000} placeholder="https://docs.google.com/presentation/d/… or https://colab.research.google.com/…" />
              </Field>
              <Field name="title" label="Title"><Input id="title" name="title" required minLength={2} maxLength={160} placeholder="Week 3 slides" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field name="kind" label="Type">
                  <NativeSelect id="kind" name="kind" defaultValue="deck">
                    {MATERIAL_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </NativeSelect>
                </Field>
                <Field name="audience" label="Who sees it">
                  <NativeSelect id="audience" name="audience" defaultValue="learners">
                    <option value="learners">Learners and you</option>
                    <option value="instructor">Only instructors</option>
                  </NativeSelect>
                </Field>
              </div>
            </FormShell>
            <p className="text-xs text-muted-foreground">
              For Google Slides or Docs, set sharing to &ldquo;Anyone with the link can view&rdquo; so learners can see it.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">Upload a file</p>
            <MaterialUpload courseId={courseId} sessionId={cls.id} action={addLiveMaterialFile} />
          </div>
        </CardContent>
      </Card>

      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <GraduationCap className="size-4" />
        Learners open this class from their course page under Live classes. They see the topic, agenda, class notes,
        learner materials and the code runner, never your speaker notes or instructor-only items.
      </p>
    </div>
  );
}
