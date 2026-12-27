"use client";
import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Copies text to the clipboard. False when the browser refused (old browsers, http pages, denied permission). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A small "Copy link" button. If the clipboard is blocked, the link shows in a box to copy by hand. */
export function CopyLinkButton({ url, label = "Copy link", className }: { url: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <button type="button"
        onClick={async () => {
          const ok = await copyText(url);
          setState(ok ? "copied" : "manual");
          if (ok) setTimeout(() => setState("idle"), 2000);
        }}
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {state === "copied" ? <Check className="size-3.5 text-success" aria-hidden /> : <Link2 className="size-3.5" aria-hidden />}
        {state === "copied" ? "Copied" : label}
      </button>
      <span aria-live="polite" className="sr-only">{state === "copied" ? "Link copied" : ""}</span>
      {state === "manual" && (
        <input readOnly value={url} aria-label="Link to copy" onFocus={(e) => e.currentTarget.select()} autoFocus
          className="h-7 w-64 max-w-full rounded-md border border-input bg-background px-2 text-xs" />
      )}
    </span>
  );
}
