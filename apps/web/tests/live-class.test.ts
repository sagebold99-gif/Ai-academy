import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asLearner,
  classClock,
  deleteClassQuestion,
  fileTypeFor,
  learnerJoinUrl,
  linkInfo,
  type LiveMaterial,
  materialView,
  parseNotebook,
  presentable,
  safeFileName,
  storagePathFor,
  uploadProblem,
  withFileType,
} from "@/lib/lms/live-materials";
import { liveClassPrepSchema, liveMaterialFileSchema, liveMaterialLinkSchema } from "@/lib/validation/builder";
import { WORKER_SOURCE } from "@/lib/python/runner";

const COURSE = "81654298-f154-4a9e-b659-2bc699fe5dd5";
const SESSION = "f2000000-0000-4000-8000-000000000001";

describe("linkInfo", () => {
  it("embeds Google Slides and offers a full-screen slideshow", () => {
    const i = linkInfo("https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit?usp=sharing");
    expect(i.embedUrl).toBe("https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/embed?start=false&loop=false&delayms=60000");
    expect(i.presentUrl).toBe("https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/present");
  });
  it("previews Docs and Drive files", () => {
    expect(linkInfo("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit").embedUrl).toBe("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/preview");
    expect(linkInfo("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view").embedUrl).toBe("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview");
  });
  it("turns a GitHub notebook into a Colab link and a raw file to render", () => {
    const i = linkInfo("https://github.com/acme/labs/blob/main/week1/intro.ipynb");
    expect(i.colabUrl).toBe("https://colab.research.google.com/github/acme/labs/blob/main/week1/intro.ipynb");
    expect(i.notebookUrl).toBe("https://raw.githubusercontent.com/acme/labs/main/week1/intro.ipynb");
  });
  it("never embeds Colab (it refuses iframes) but keeps the link", () => {
    const i = linkInfo("https://colab.research.google.com/drive/1AbCdEfGhIjKlMnOp");
    expect(i.embedUrl).toBeNull();
    expect(i.colabUrl).toBe("https://colab.research.google.com/drive/1AbCdEfGhIjKlMnOp");
  });
  it("ignores non-https and lookalike hosts", () => {
    expect(linkInfo("http://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit").embedUrl).toBeNull();
    expect(linkInfo("https://docs.google.com.evil.example/presentation/d/1AbCdEfGhIjKlMnOp/edit").embedUrl).toBeNull();
    expect(linkInfo("javascript:alert(1)").embedUrl).toBeNull();
  });
});

describe("sharing and deleting a class", () => {
  it("keeps instructor-only items out of the Present window, in order", () => {
    const items = [{ id: "a", audience: "learners" as const }, { id: "b", audience: "instructor" as const }, { id: "c", audience: "learners" as const }];
    expect(presentable(items).map((m) => m.id)).toEqual(["a", "c"]);
  });
  it("shows an instructor what a learner gets", () => {
    const room = asLearner({ editor: true, topic: "T", speaker_notes_md: "SECRET", learner_notes_md: "Read this", starter_code: null,
      materials: [{ id: "a", audience: "learners" }, { id: "b", audience: "instructor" }] as LiveMaterial[] });
    expect(room.speaker_notes_md).toBeNull();
    expect(room.materials.map((m) => m.id)).toEqual(["a"]);
    const links = { join_url: "https://meet.google.com/x", join_opens_at: "2027-01-11T10:45:00Z" };
    const t = (iso: string) => new Date(iso).getTime();
    expect(learnerJoinUrl(links, true, t("2027-01-11T10:44:00Z"))).toBeNull();
    expect(learnerJoinUrl(links, true, t("2027-01-11T10:45:00Z"))).toBe(links.join_url);
    // For learners the database already decided, so a server clock a second behind doesn't hide the link.
    expect(learnerJoinUrl(links, false, t("2027-01-11T10:44:59Z"))).toBe(links.join_url);
    expect(learnerJoinUrl(null, false, 0)).toBeNull();
  });
  it("says what goes with a deleted class", () => {
    expect(deleteClassQuestion("Tool use")).toContain('Delete "Tool use"? Its notes and files');
  });
});

describe("materialView", () => {
  it("shows uploaded notebooks, PDFs and images inside the page", () => {
    const base = { url: null, mime_type: null, signed_url: "https://x.supabase.co/storage/v1/object/sign/f?token=t" };
    expect(materialView({ ...base, storage_path: "a/b/c-lab.ipynb", file_name: "lab.ipynb" })?.mode).toBe("notebook");
    expect(materialView({ ...base, storage_path: "a/b/c-deck.pdf", file_name: "deck.pdf" })?.mode).toBe("embed");
    expect(materialView({ ...base, storage_path: "a/b/c-chart.png", file_name: "chart.png" })?.mode).toBe("image");
    expect(materialView({ ...base, storage_path: "a/b/c-deck.pptx", file_name: "deck.pptx" })).toMatchObject({ mode: "office", format: "pptx" });
    expect(materialView({ ...base, storage_path: "a/b/c-plan.docx", file_name: "Plan.docx" })).toMatchObject({ mode: "office", format: "docx" });
    expect(materialView({ ...base, storage_path: "a/b/c-data.csv", file_name: "data.csv" })?.mode).toBe("link");
  });
  it("has nothing to show for a file without a signed link", () => {
    expect(materialView({ url: null, storage_path: "a/b/c.pdf", file_name: "c.pdf", mime_type: null, signed_url: null })).toBeNull();
  });
});

describe("files", () => {
  it("knows the bucket's file types", () => {
    expect(fileTypeFor("Week 1.IPYNB")).toEqual({ mime: "application/x-ipynb+json", kind: "notebook" });
    expect(fileTypeFor("slides.pdf")?.kind).toBe("deck");
    expect(fileTypeFor("Handout.docx")?.kind).toBe("notes");
    expect(fileTypeFor("malware.exe")).toBeNull();
  });
  it("explains a refused upload", () => {
    expect(uploadProblem("mime type application/x is not supported")).toContain("Save it as a PDF");
    expect(uploadProblem("Bucket not found")).toContain("not switched on yet");
    expect(uploadProblem("The network failed")).toBe("Upload failed: The network failed");
  });
  it("makes storage-safe names inside the class folder", () => {
    expect(safeFileName("Week 1: RAG / Evals (final).PDF")).toBe("week-1-rag-evals-final.pdf");
    expect(safeFileName("../../etc/passwd")).toBe("etc-passwd");
    const p = storagePathFor(COURSE, SESSION, "Intro Lab.ipynb", "0123456789abcdef");
    expect(p).toBe(`${COURSE}/${SESSION}/0123456789ab-intro-lab.ipynb`);
    expect(liveMaterialFileSchema.safeParse({
      sessionId: SESSION, kind: "notebook", title: "Lab", storage_path: p, file_name: "Intro Lab.ipynb",
      mime_type: "application/x-ipynb+json", size_bytes: "1200", audience: "learners",
    }).success).toBe(true);
    expect(liveMaterialFileSchema.safeParse({
      sessionId: SESSION, kind: "notebook", title: "Lab", storage_path: `${COURSE}/../x.ipynb`, file_name: "x",
      mime_type: "x", size_bytes: "1", audience: "learners",
    }).success).toBe(false);
  });
});

describe("parseNotebook", () => {
  const nb = JSON.stringify({
    nbformat: 4,
    metadata: { kernelspec: { language: "python" } },
    cells: [
      { cell_type: "markdown", source: ["# Title\n", "Some text"] },
      { cell_type: "code", source: "print('hi')", outputs: [{ output_type: "stream", name: "stdout", text: ["hi\n"] }] },
      { cell_type: "code", source: "1/0", outputs: [{ output_type: "error", ename: "ZeroDivisionError", evalue: "x", traceback: ["\u001b[31mZeroDivisionError\u001b[0m: division by zero"] }] },
      { cell_type: "code", source: "plot()", outputs: [{ output_type: "display_data", data: { "image/png": "iVBORw0KGgo=\n", "text/plain": "<Figure>" } }] },
    ],
  });
  it("reads markdown, code, saved output, errors without colour codes and images", () => {
    const r = parseNotebook(nb);
    expect(r.language).toBe("python");
    expect(r.cells.map((c) => c.type)).toEqual(["markdown", "code", "code", "code"]);
    expect(r.cells[0]!.source).toBe("# Title\nSome text");
    expect(r.cells[1]!.outputs).toEqual([{ kind: "text", text: "hi\n", error: false }]);
    expect(r.cells[2]!.outputs[0]).toEqual({ kind: "text", text: "ZeroDivisionError: division by zero", error: true });
    expect(r.cells[3]!.outputs[0]).toEqual({ kind: "image", src: "data:image/png;base64,iVBORw0KGgo=" });
  });
  it("takes a .py script as one code cell and refuses junk", () => {
    expect(parseNotebook("print(1)", "lab.py").cells).toEqual([{ type: "code", source: "print(1)", outputs: [] }]);
    expect(() => parseNotebook("not json")).toThrow("not a valid notebook");
    expect(() => parseNotebook('{"cells": 3}')).toThrow();
  });
  it("drops image data that isn't base64", () => {
    const bad = JSON.stringify({ cells: [{ cell_type: "code", source: "", outputs: [{ output_type: "display_data", data: { "image/png": "\"><script>" } }] }] });
    expect(parseNotebook(bad).cells[0]!.outputs).toEqual([]);
  });
});

describe("classClock", () => {
  const start = "2026-12-26T10:00:00Z";
  const t = (iso: string) => new Date(iso).getTime();
  it("counts down, then up, then past the end", () => {
    expect(classClock(start, 60, t("2026-12-26T09:48:00Z"))).toEqual({ phase: "before", minutes: 12 });
    expect(classClock(start, 60, t("2026-12-26T10:34:30Z"))).toEqual({ phase: "live", minutes: 34 });
    expect(classClock(start, 60, t("2026-12-26T11:05:00Z"))).toEqual({ phase: "over", minutes: 5 });
  });
});

describe("validation", () => {
  it("keeps starter code as typed and empties blank fields", () => {
    const r = liveClassPrepSchema.parse({ sessionId: SESSION, topic: "  ", speaker_notes_md: "notes", learner_notes_md: "", starter_code: "    x = 1\r\n" });
    expect(r).toEqual({ sessionId: SESSION, topic: null, speaker_notes_md: "notes", learner_notes_md: null, starter_code: "    x = 1\n" });
  });
  it("takes only https links", () => {
    const ok = { sessionId: SESSION, kind: "deck", title: "Slides", url: "https://docs.google.com/presentation/d/x/edit" };
    expect(liveMaterialLinkSchema.safeParse(ok).success).toBe(true);
    expect(liveMaterialLinkSchema.safeParse({ ...ok, url: "javascript:alert(1)" }).success).toBe(false);
    expect(liveMaterialLinkSchema.parse(ok).audience).toBe("learners");
  });
});

describe("python worker", () => {
  it("loads a pinned Pyodide as a module and keeps its helpers private", () => {
    expect(WORKER_SOURCE).toContain('"https://cdn.jsdelivr.net/pyodide/v314.0.8/full/"');
    expect(WORKER_SOURCE).toContain('import(INDEX + "pyodide.mjs")');
    expect(WORKER_SOURCE).toContain("loadPackagesFromImports");
    expect(() => new Function(`return async function(){${WORKER_SOURCE.replace(/import\(/g, "(async()=>0)(")}}`)).not.toThrow();
  });
});

describe("class page queries", () => {
  // Columns live_sessions grants to the API roles for select (migrations 20261218000400 and 20261226900000).
  const GRANTED = ["id", "course_id", "title", "description", "starts_at", "duration_minutes", "provider", "status", "created_by", "created_at", "updated_at", "topic"];
  it("select only granted columns, so the pages never hit a permission error", () => {
    // Read the constants from source: importing the modules would need the Supabase environment.
    const read = (f: string, name: string) => {
      const m = readFileSync(resolve(__dirname, "../src/lib/lms", f), "utf8").match(new RegExp(`${name} = "([^"]+)"`));
      return m![1]!.split(",").map((x) => x.trim());
    };
    for (const c of [...read("live-room.ts", "CLASS_COLUMNS"), ...read("live.ts", "LIVE_COLUMNS")]) expect(GRANTED).toContain(c);
  });
});

describe("withFileType", () => {
  it("gives an untyped notebook the type the bucket accepts", async () => {
    const raw = new File(['{"cells":[]}'], "lab.ipynb", { type: "" });
    const typed = withFileType(raw, "application/x-ipynb+json");
    expect(typed.type).toBe("application/x-ipynb+json");
    expect(typed.name).toBe("lab.ipynb");
    expect(await typed.text()).toBe('{"cells":[]}');
  });
  it("keeps a file that already has the right type", () => {
    const pdf = new File(["x"], "deck.pdf", { type: "application/pdf" });
    expect(withFileType(pdf, "application/pdf")).toBe(pdf);
  });
});
