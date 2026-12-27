"use client";
import { useRef, useState } from "react";
import { FileText, Link2, Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LESSON_FILES_BUCKET, lessonFileName, lessonFileUrl, MAX_RESOURCES, parseLessonFileUrl, resourceLines, type LessonResource } from "@/lib/lms/lesson-files";
import { ACCEPTED_EXTENSIONS, fileTypeFor, formatBytes, MAX_FILE_BYTES, uploadProblem, withFileType } from "@/lib/lms/live-materials";
import { createClient } from "@/lib/supabase/client";

type Row = LessonResource & { key: number };

/**
 * A lesson's links and files, inside the lesson form. A file goes from the browser straight to the private
 * lesson-files bucket (only this course's editors may write there); the list itself is saved with the lesson.
 */
export function ResourcesEditor({ lessonId, initial }: { lessonId: string; initial: LessonResource[] }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map((r, i) => ({ ...r, key: i })));
  const nextKey = useRef(initial.length);
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const full = rows.length >= MAX_RESOURCES;

  const add = (r: LessonResource) => setRows((prev) => [...prev, { ...r, key: nextKey.current++ }]);
  const change = (key: number, part: Partial<LessonResource>) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...part } : r)));

  async function upload(file: File) {
    const type = fileTypeFor(file.name);
    if (!type) return setNote({ ok: false, text: `This file type isn't supported. Use ${ACCEPTED_EXTENSIONS.join(", ")}.` });
    if (file.size > MAX_FILE_BYTES) return setNote({ ok: false, text: `Files can be up to ${formatBytes(MAX_FILE_BYTES)}. This one is ${formatBytes(file.size)}.` });
    setBusy(true);
    setNote(null);
    const name = lessonFileName(file.name, crypto.randomUUID().replace(/-/g, ""));
    const { error } = await createClient().storage.from(LESSON_FILES_BUCKET)
      .upload(`${lessonId}/${name}`, withFileType(file, type.mime), { contentType: type.mime, upsert: false });
    setBusy(false);
    if (error) return setNote({ ok: false, text: uploadProblem(error.message) });
    add({ label: file.name.replace(/\.[^.]+$/, "").slice(0, 120), url: lessonFileUrl(lessonId, name) });
    setNote({ ok: true, text: `${file.name} uploaded. Press Save lesson so learners get it.` });
  }

  return (
    <div id="resources" role="group" aria-label="Resources" className="flex flex-col gap-3">
      <input type="hidden" name="resources" value={resourceLines(rows)} />
      {rows.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rows.map((r, i) => {
            const isFile = !!parseLessonFileUrl(r.url);
            return (
              <li key={r.key} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
                {isFile ? <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                <Input aria-label={`Name of resource ${i + 1}`} value={r.label} maxLength={120} placeholder="Name learners see" className="min-w-40 flex-1"
                  onChange={(e) => change(r.key, { label: e.target.value })} />
                {isFile ? (
                  <a href={r.url} target="_blank" rel="noopener noreferrer" className="px-2 text-sm text-primary hover:underline">Open file</a>
                ) : (
                  <Input aria-label={`Link of resource ${i + 1}`} value={r.url} maxLength={500} inputMode="url" placeholder="https://…" className="min-w-40 flex-[2]"
                    onChange={(e) => change(r.key, { url: e.target.value })} />
                )}
                <Button type="button" size="sm" variant="ghost" onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}>
                  <Trash2 /><span className="sr-only">Remove {r.label || `resource ${i + 1}`}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={full} onClick={() => { setNote(null); add({ label: "", url: "" }); }}><Link2 /> Add a link</Button>
        <Button type="button" size="sm" variant="outline" disabled={full || busy} onClick={() => picker.current?.click()}>
          {busy ? <Loader2 className="animate-spin" /> : <Upload />} {busy ? "Uploading…" : "Upload a file"}
        </Button>
        <input ref={picker} type="file" hidden aria-label="Upload a file" accept={ACCEPTED_EXTENSIONS.join(",")}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
        {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? "text-sm text-muted-foreground" : "text-sm text-destructive"}>{note.text}</p>}
      </div>
    </div>
  );
}
