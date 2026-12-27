"use client";
import { lazy, Suspense } from "react";
import { ExternalLink, Presentation } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { materialView, type LiveMaterial } from "@/lib/lms/live-materials";
import { NotebookView } from "./notebook-view";

/** The Word and PowerPoint reader loads only when a class has such a file. */
const OfficeView = lazy(() => import("./office-view"));

/**
 * One class material, shown the best way its host allows: inside the page, as a runnable notebook, or a link.
 * `fill` gives a deck the whole window, for the Present page.
 */
export function MaterialView({ material, tall = false, fill = false }: { material: LiveMaterial; tall?: boolean; fill?: boolean }) {
  const v = materialView(material);
  if (!v) return <p className="text-sm text-muted-foreground">This file is not available right now. Refresh the page to try again.</p>;
  if (v.mode === "notebook") {
    return <NotebookView src={v.src} fileName={material.file_name} colabUrl={v.colabUrl} downloadName={v.downloadName} />;
  }
  if (v.mode === "office") {
    return (
      <Suspense fallback={<p className="text-sm text-muted-foreground">Opening the file…</p>}>
        <OfficeView src={v.src} format={v.format} title={material.title} fileName={material.file_name} fill={fill} />
      </Suspense>
    );
  }
  if (v.mode === "image") {
    // eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived file link
    return <img src={v.src} alt={material.title} className="max-w-full rounded-md border border-border" />;
  }
  const open = (
    <a href={v.openUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm", variant: "outline" })}>
      Open in a new tab <ExternalLink />
    </a>
  );
  if (v.mode === "embed") {
    return (
      <div className="flex flex-col gap-2">
        <div className={`relative w-full overflow-hidden rounded-md border border-border bg-muted ${fill ? "h-[calc(100dvh-7rem)] min-h-80" : tall ? "aspect-[4/3] lg:aspect-video" : "aspect-video"}`}>
          <iframe
            src={v.src}
            title={material.title}
            className="absolute inset-0 size-full"
            allow="fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            loading="lazy"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {v.presentUrl && (
            <a href={v.presentUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm" })}>
              <Presentation /> Present full screen
            </a>
          )}
          {!fill && open}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {v.colabUrl && (
        <a href={v.colabUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm" })}>
          Open in Colab <ExternalLink />
        </a>
      )}
      {open}
    </div>
  );
}
