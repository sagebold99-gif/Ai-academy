/**
 * Live class materials: pure helpers shared by the instructor's prepare and teach pages and the learner's class page.
 * No server or browser APIs here, so everything is unit tested (tests/live-class.test.ts).
 */

export const LIVE_FILES_BUCKET = "live-class-files";
export const MATERIAL_KINDS = ["deck", "notebook", "notes", "link"] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];
export const MATERIAL_AUDIENCES = ["learners", "instructor"] as const;
export type MaterialAudience = (typeof MATERIAL_AUDIENCES)[number];
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export const KIND_LABEL: Record<MaterialKind, string> = {
  deck: "Slide deck",
  notebook: "Notebook",
  notes: "Notes",
  link: "Link",
};

/** One material as live_class_room() returns it, plus a signed link for files (added on the server). */
export type LiveMaterial = {
  id: string;
  kind: MaterialKind;
  title: string;
  url: string | null;
  storage_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  audience: MaterialAudience;
  position: number;
  signed_url?: string | null;
};

export type LiveRoom = {
  editor: boolean;
  topic: string | null;
  speaker_notes_md: string | null;
  learner_notes_md: string | null;
  starter_code: string | null;
  materials: LiveMaterial[];
};

/** What the Present window may show: learners will see that screen, so nothing marked "Only instructors". */
export function presentable<T extends { audience: MaterialAudience }>(materials: T[]): T[] {
  return materials.filter((m) => m.audience === "learners");
}

/** A class's room with only what its learners get, whoever opened it. */
export function asLearner(room: LiveRoom): LiveRoom {
  return { ...room, speaker_notes_md: null, materials: presentable(room.materials) };
}

/**
 * The join link as a learner gets it. The database holds it back from learners until 15 minutes before the start; it
 * always gives it to whoever teaches the class, so for them the same wait is applied here.
 */
export function learnerJoinUrl(links: { join_url: string | null; join_opens_at: string } | null, editor: boolean, nowMs: number): string | null {
  if (!links?.join_url || (editor && nowMs < new Date(links.join_opens_at).getTime())) return null;
  return links.join_url;
}

/** Asked before a class is deleted. */
export function deleteClassQuestion(title: string): string {
  return `Delete "${title}"? Its notes and files are deleted too, and this can't be undone.`;
}

// ---------------------------------------------------------------- files

/** File types the buckets take (supabase migrations 20261226900000 and 20270111000000), keyed by extension. */
const FILE_TYPES: Record<string, { mime: string; kind: MaterialKind }> = {
  pdf: { mime: "application/pdf", kind: "deck" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "deck" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "notes" },
  ipynb: { mime: "application/x-ipynb+json", kind: "notebook" },
  py: { mime: "text/x-python", kind: "notebook" },
  md: { mime: "text/markdown", kind: "notes" },
  txt: { mime: "text/plain", kind: "notes" },
  csv: { mime: "text/csv", kind: "link" },
  json: { mime: "application/json", kind: "link" },
  png: { mime: "image/png", kind: "notes" },
  jpg: { mime: "image/jpeg", kind: "notes" },
  jpeg: { mime: "image/jpeg", kind: "notes" },
  webp: { mime: "image/webp", kind: "notes" },
};
export const ACCEPTED_EXTENSIONS = Object.keys(FILE_TYPES).map((e) => `.${e}`);

/** Said when the storage refuses an upload, in words an instructor can act on. */
export function uploadProblem(message: string): string {
  if (/mime type/i.test(message)) return "This site can't take that file type yet. Save it as a PDF and upload that.";
  if (/bucket not found/i.test(message)) return "File uploads for lessons are not switched on yet. Add a link for now.";
  if (/row-level security|unauthorized/i.test(message)) return "You can't add files here. Refresh the page and try again.";
  return `Upload failed: ${message}`;
}

export function fileExtension(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1]! : "";
}

export function fileTypeFor(name: string): { mime: string; kind: MaterialKind } | null {
  return FILE_TYPES[fileExtension(name)] ?? null;
}

/** A storage-safe file name: lowercase letters, digits, dot, dash and underscore, at most 80 characters. */
export function safeFileName(name: string): string {
  const ext = fileExtension(name);
  const base = name
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70);
  return `${base || "file"}${ext ? `.${ext}` : ""}`;
}

/** <course>/<session>/<random>-<name>: the folder the bucket's policies expect. */
export function storagePathFor(courseId: string, sessionId: string, fileName: string, random: string): string {
  return `${courseId}/${sessionId}/${random.slice(0, 12)}-${safeFileName(fileName)}`;
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------------------------------------------------------------- links

export type LinkInfo = {
  /** Where the material can be shown inside the page (an iframe), when the host allows it. */
  embedUrl: string | null;
  /** Opens the notebook in Google Colab. */
  colabUrl: string | null;
  /** Raw .ipynb the page can fetch and render (GitHub). */
  notebookUrl: string | null;
  /** Full-screen slideshow, where the host has one. */
  presentUrl: string | null;
  host: string;
};

function parse(url: string): URL | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

export function linkInfo(url: string): LinkInfo {
  const none: LinkInfo = { embedUrl: null, colabUrl: null, notebookUrl: null, presentUrl: null, host: "" };
  const u = parse(url);
  if (!u) return none;
  const host = u.hostname.toLowerCase();
  const info: LinkInfo = { ...none, host };

  if (host === "docs.google.com") {
    const m = u.pathname.match(/^\/(presentation|document|spreadsheets)\/d\/([A-Za-z0-9_-]{10,})/);
    if (m) {
      const base = `https://docs.google.com/${m[1]}/d/${m[2]}`;
      if (m[1] === "presentation") {
        info.embedUrl = `${base}/embed?start=false&loop=false&delayms=60000`;
        info.presentUrl = `${base}/present`;
      } else {
        info.embedUrl = `${base}/preview`;
      }
    }
    return info;
  }
  if (host === "drive.google.com") {
    const m = u.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,})/);
    if (m) info.embedUrl = `https://drive.google.com/file/d/${m[1]}/preview`;
    return info;
  }
  if (host === "colab.research.google.com") {
    // Colab refuses to be shown inside other sites, so it always opens in a new tab.
    info.colabUrl = `https://colab.research.google.com${u.pathname}${u.search}`;
    const gh = u.pathname.match(/^\/github\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+\.ipynb)$/);
    if (gh) info.notebookUrl = `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}/${gh[4]}`;
    return info;
  }
  if (host === "github.com") {
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+\.ipynb)$/);
    if (m) {
      info.colabUrl = `https://colab.research.google.com/github/${m[1]}/${m[2]}/blob/${m[3]}/${m[4]}`;
      info.notebookUrl = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
    }
    return info;
  }
  if (host === "raw.githubusercontent.com") {
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/([^/]+)\/(.+\.ipynb)$/);
    if (m) {
      info.notebookUrl = `https://raw.githubusercontent.com${u.pathname}`;
      info.colabUrl = `https://colab.research.google.com/github/${m[1]}/${m[2]}/blob/${m[3]}/${m[4]}`;
    }
    return info;
  }
  if (host === "www.canva.com" || host === "canva.com") {
    const m = u.pathname.match(/^\/design\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/(view|edit)/);
    if (m) info.embedUrl = `https://www.canva.com/design/${m[1]}/${m[2]}/view?embed`;
    return info;
  }
  return info;
}

/** How a material is shown: inside the page, as a notebook, or as a link out. */
export type MaterialView =
  | { mode: "embed"; src: string; presentUrl: string | null; openUrl: string }
  | { mode: "notebook"; src: string; colabUrl: string | null; openUrl: string; downloadName: string | null }
  | { mode: "image"; src: string; openUrl: string }
  | { mode: "office"; format: "docx" | "pptx"; src: string; openUrl: string }
  | { mode: "link"; openUrl: string; colabUrl: string | null };

export function materialView(m: Pick<LiveMaterial, "url" | "storage_path" | "file_name" | "mime_type" | "signed_url">): MaterialView | null {
  if (m.storage_path) {
    const src = m.signed_url;
    if (!src) return null;
    const ext = fileExtension(m.file_name ?? m.storage_path);
    if (ext === "ipynb") return { mode: "notebook", src, colabUrl: null, openUrl: src, downloadName: m.file_name };
    if (ext === "pdf") return { mode: "embed", src, presentUrl: null, openUrl: src };
    if (ext === "docx" || ext === "pptx") return { mode: "office", format: ext, src, openUrl: src };
    if (["png", "jpg", "jpeg", "webp"].includes(ext)) return { mode: "image", src, openUrl: src };
    return { mode: "link", openUrl: src, colabUrl: null };
  }
  if (!m.url) return null;
  const info = linkInfo(m.url);
  if (info.notebookUrl) return { mode: "notebook", src: info.notebookUrl, colabUrl: info.colabUrl, openUrl: m.url, downloadName: null };
  if (info.embedUrl) return { mode: "embed", src: info.embedUrl, presentUrl: info.presentUrl, openUrl: m.url };
  return { mode: "link", openUrl: m.url, colabUrl: info.colabUrl };
}

// ---------------------------------------------------------------- notebooks

export type NotebookOutput = { kind: "text"; text: string; error?: boolean } | { kind: "image"; src: string };
export type NotebookCell = { type: "markdown" | "code" | "raw"; source: string; outputs: NotebookOutput[] };
export type Notebook = { language: string; cells: NotebookCell[] };

const MAX_CELLS = 400;
const MAX_TEXT = 20_000;

function joinSource(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : "")).join("");
  return typeof v === "string" ? v : "";
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

function outputsOf(raw: unknown): NotebookOutput[] {
  if (!Array.isArray(raw)) return [];
  const out: NotebookOutput[] = [];
  for (const o of raw as Record<string, unknown>[]) {
    if (!o || typeof o !== "object") continue;
    if (o.output_type === "stream") {
      out.push({ kind: "text", text: joinSource(o.text).slice(0, MAX_TEXT), error: o.name === "stderr" });
    } else if (o.output_type === "error") {
      const tb = Array.isArray(o.traceback) ? (o.traceback as unknown[]).map(String).join("\n") : `${o.ename}: ${o.evalue}`;
      out.push({ kind: "text", text: tb.replace(ANSI, "").slice(0, MAX_TEXT), error: true });
    } else if (o.output_type === "execute_result" || o.output_type === "display_data") {
      const data = (o.data ?? {}) as Record<string, unknown>;
      const png = joinSource(data["image/png"]).replace(/\s/g, "");
      const jpeg = joinSource(data["image/jpeg"]).replace(/\s/g, "");
      if (png && /^[A-Za-z0-9+/=]+$/.test(png)) out.push({ kind: "image", src: `data:image/png;base64,${png}` });
      else if (jpeg && /^[A-Za-z0-9+/=]+$/.test(jpeg)) out.push({ kind: "image", src: `data:image/jpeg;base64,${jpeg}` });
      else if (data["text/plain"] != null) out.push({ kind: "text", text: joinSource(data["text/plain"]).slice(0, MAX_TEXT) });
    }
  }
  return out;
}

/** Reads a Jupyter notebook (nbformat 4, or a plain .py script as one code cell). Throws on anything else. */
export function parseNotebook(text: string, fileName = "notebook.ipynb"): Notebook {
  if (fileExtension(fileName) === "py") return { language: "python", cells: [{ type: "code", source: text.slice(0, 200_000), outputs: [] }] };
  let nb: Record<string, unknown>;
  try {
    nb = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("This file is not a valid notebook");
  }
  if (!nb || !Array.isArray(nb.cells)) throw new Error("This file is not a valid notebook");
  const meta = (nb.metadata ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const language = String(meta.kernelspec?.language ?? meta.language_info?.name ?? "python").toLowerCase();
  const cells: NotebookCell[] = [];
  for (const c of (nb.cells as Record<string, unknown>[]).slice(0, MAX_CELLS)) {
    if (!c || typeof c !== "object") continue;
    const type = c.cell_type === "markdown" || c.cell_type === "code" ? c.cell_type : "raw";
    cells.push({ type, source: joinSource(c.source).slice(0, 100_000), outputs: type === "code" ? outputsOf(c.outputs) : [] });
  }
  return { language, cells };
}

/** The class's countdown: minutes to the start, or minutes since it began, and whether it has run over. */
export function classClock(startsAtIso: string, durationMinutes: number, nowMs: number): { phase: "before" | "live" | "over"; minutes: number } {
  const start = new Date(startsAtIso).getTime();
  const end = start + durationMinutes * 60_000;
  if (nowMs < start) return { phase: "before", minutes: Math.ceil((start - nowMs) / 60_000) };
  if (nowMs <= end) return { phase: "live", minutes: Math.floor((nowMs - start) / 60_000) };
  return { phase: "over", minutes: Math.floor((nowMs - end) / 60_000) };
}

/**
 * Supabase Storage sends a File or Blob as form data and takes its type from
 * the file itself, ignoring the contentType option. Browsers often give .ipynb,
 * .py and .md files an empty type, which Storage reads as
 * application/octet-stream and the bucket refuses. So hand over a copy of the
 * file that carries the type we picked from its extension.
 */
export function withFileType(file: File, mime: string): File {
  if (file.type === mime) return file;
  return new File([file], file.name, { type: mime, lastModified: file.lastModified });
}
