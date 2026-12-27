"use client";
import { Search } from "lucide-react";
import { openPalette } from "@/components/command-palette";
import { cn } from "@/lib/utils";

/**
 * Opens the Ctrl+K palette. `compact` is an icon button (phones, tight headers); otherwise it reads "Search" with the
 * shortcut on wider screens and folds to the icon on phones.
 */
export function SearchButton({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <button type="button" onClick={openPalette} aria-label="Search courses, lessons and pages" aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Meta+K" title="Search (Ctrl + K)"
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-md text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact ? "w-9 justify-center" : "w-9 justify-center sm:w-auto sm:border sm:border-border sm:bg-background sm:px-2.5",
        className,
      )}>
      <Search className="size-4" aria-hidden />
      {!compact && (
        <>
          <span className="hidden sm:inline">Search</span>
          <kbd className="hidden rounded border border-border bg-muted px-1 font-sans text-[10px] lg:inline">Ctrl K</kbd>
        </>
      )}
    </button>
  );
}
