"use client";
import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, NativeSelect } from "@/components/ui/input";
import { idleState, type ActionState } from "@/lib/action-state";
import {
  ACCEPTED_EXTENSIONS,
  fileTypeFor,
  formatBytes,
  KIND_LABEL,
  LIVE_FILES_BUCKET,
  MATERIAL_KINDS,
  MAX_FILE_BYTES,
  storagePathFor,
  type MaterialKind,
  uploadProblem,
  withFileType,
} from "@/lib/lms/live-materials";
import { createClient } from "@/lib/supabase/client";

/**
 * Uploads a deck or notebook straight from the browser to the private files bucket (so big files never pass
 * through a Vercel function), then records it with the server action. The bucket's policies only let this
 * course's editors write into this class's folder.
 */
export function MaterialUpload({
  courseId,
  sessionId,
  action,
}: {
  courseId: string;
  sessionId: string;
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<MaterialKind>("deck");
  const [audience, setAudience] = useState("learners");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function pick(f: File | null) {
    setMsg(null);
    setFile(f);
    if (!f) return;
    const t = fileTypeFor(f.name);
    if (!t) return setMsg({ ok: false, text: `This file type isn't supported. Use ${ACCEPTED_EXTENSIONS.join(", ")}.` });
    if (f.size > MAX_FILE_BYTES) return setMsg({ ok: false, text: `Files can be up to ${formatBytes(MAX_FILE_BYTES)}. This one is ${formatBytes(f.size)}.` });
    setKind(t.kind);
    setTitle((prev) => prev || f.name.replace(/\.[^.]+$/, "").slice(0, 160));
  }

  async function upload() {
    if (!file) return;
    const t = fileTypeFor(file.name);
    if (!t || file.size > MAX_FILE_BYTES) return;
    if (title.trim().length < 2) return setMsg({ ok: false, text: "Give it a title of at least 2 characters." });
    setBusy(true);
    setMsg(null);
    const path = storagePathFor(courseId, sessionId, file.name, crypto.randomUUID().replace(/-/g, ""));
    const supabase = createClient();
    const { error } = await supabase.storage.from(LIVE_FILES_BUCKET).upload(path, withFileType(file, t.mime), { contentType: t.mime, upsert: false });
    if (error) {
      setBusy(false);
      return setMsg({ ok: false, text: uploadProblem(error.message) });
    }
    const fd = new FormData();
    fd.set("sessionId", sessionId);
    fd.set("kind", kind);
    fd.set("title", title.trim());
    fd.set("storage_path", path);
    fd.set("file_name", file.name.slice(0, 200));
    fd.set("mime_type", t.mime);
    fd.set("size_bytes", String(file.size));
    fd.set("audience", audience);
    const r = await action(idleState, fd);
    setBusy(false);
    if (r.status === "error") return setMsg({ ok: false, text: r.message });
    setMsg({ ok: true, text: `${file.name} uploaded` });
    setFile(null);
    setTitle("");
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor={`file-${sessionId}`}>File (PDF, PowerPoint, Word, .ipynb notebook, .py, notes, images, CSV; up to 25 MB)</Label>
        <Input
          ref={inputRef}
          id={`file-${sessionId}`}
          type="file"
          accept={ACCEPTED_EXTENSIONS.join(",")}
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`ftitle-${sessionId}`}>Title</Label>
        <Input id={`ftitle-${sessionId}`} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="Week 3 slides" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`fkind-${sessionId}`}>Type</Label>
          <NativeSelect id={`fkind-${sessionId}`} value={kind} onChange={(e) => setKind(e.target.value as MaterialKind)}>
            {MATERIAL_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`faud-${sessionId}`}>Who sees it</Label>
          <NativeSelect id={`faud-${sessionId}`} value={audience} onChange={(e) => setAudience(e.target.value)}>
            <option value="learners">Learners and you</option>
            <option value="instructor">Only instructors</option>
          </NativeSelect>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="button" onClick={() => void upload()} disabled={!file || busy || !fileTypeFor(file?.name ?? "") || (file?.size ?? 0) > MAX_FILE_BYTES}>
          {busy ? <Loader2 className="animate-spin" /> : <Upload />} {busy ? "Uploading…" : "Upload"}
        </Button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-muted-foreground" : "text-sm text-destructive"}>{msg.text}</p>}
      </div>
    </div>
  );
}
