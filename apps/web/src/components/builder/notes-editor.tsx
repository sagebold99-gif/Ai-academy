"use client";
import { lazy, Suspense, useState } from "react";
import { AutosaveTextarea } from "@/components/autosave";
import { cn } from "@/lib/utils";

/** The learner's Markdown, with its code colours and interactive blocks, loads on the first Preview. */
const Markdown = lazy(() => import("@/components/markdown").then((m) => ({ default: m.Markdown })));

/** A Markdown box with Write and Preview. Preview shows the text as learners will see it, before it is saved. */
export function NotesEditor({ className, ...props }: React.ComponentProps<typeof AutosaveTextarea> & { id: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  const tab = (on: boolean) => cn("rounded px-2.5 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "bg-background shadow-xs" : "text-muted-foreground hover:text-foreground");
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Write or preview" className="flex w-fit gap-1 rounded-md bg-muted p-1">
        <button type="button" aria-pressed={preview === null} className={tab(preview === null)} onClick={() => setPreview(null)}>Write</button>
        <button type="button" aria-pressed={preview !== null} className={tab(preview !== null)}
          onClick={() => setPreview((document.getElementById(props.id) as HTMLTextAreaElement | null)?.value ?? "")}>Preview</button>
      </div>
      {/* The box stays in the form while the preview shows, so Save keeps the text. */}
      <div hidden={preview !== null}><AutosaveTextarea className={className} {...props} /></div>
      {preview !== null && (
        <div className="min-h-32 rounded-md border border-border p-4">
          {preview.trim() ? (
            <Suspense fallback={<p className="text-sm text-muted-foreground">Loading the preview…</p>}><Markdown>{preview}</Markdown></Suspense>
          ) : <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>}
        </div>
      )}
    </div>
  );
}
