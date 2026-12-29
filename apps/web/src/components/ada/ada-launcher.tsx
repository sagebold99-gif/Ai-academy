"use client";
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AgentAvatar } from "@/components/agent-avatar";
import { ADA } from "@/lib/ada/persona";
import { cn } from "@/lib/utils";

// The floating "Ask Ada" button on every page. It is the only part of Ada in the page's own JavaScript: the panel,
// the chat logic and everything else load on the first hover, focus or press (React.lazy), and nothing is fetched
// until the panel opens. Docs: docs/ada.md.

const loadPanel = () => import("./ada-panel");
const AdaPanel = lazy(loadPanel);

/**
 * No Ada while an exam is being taken (she would be a way round the exam's rules), nor on the pages an instructor has
 * open during class: the Present page is shared with the class, and on the Teach page she covered the speaker notes.
 */
export function hiddenOn(path: string): boolean {
  return /^\/dashboard\/exams\/[^/]+/.test(path) || /^\/dashboard\/coding\/tests\/[^/]+/.test(path)
    || /^\/instructor\/present\/[^/]+/.test(path) || /^\/instructor\/.+\/teach$/.test(path);
}

/** Instructor pages have Save and Delete buttons down the page, so there the button is only Ada's picture. */
export function smallOn(path: string): boolean {
  return /^\/instructor(\/|$)/.test(path);
}

/** Lesson pages have a sticky quiz bar at the bottom, so the button sits higher there. */
export function raisedOn(path: string): boolean {
  return /^\/learn\/[^/]+\/[^/]+/.test(path);
}

export function AdaLauncher() {
  const path = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    // Back to the button, so keyboard users stay where they were.
    requestAnimationFrame(() => buttonRef.current?.focus());
  }, []);

  if (hiddenOn(path)) return null;

  return (
    <>
      {!open && (
        <button ref={buttonRef} type="button" aria-label="Ask Ada, the AI support assistant" aria-haspopup="dialog" data-tour="ada"
          onPointerEnter={loadPanel} onFocus={loadPanel}
          onClick={() => { setMounted(true); setOpen(true); }}
          className={cn(raisedOn(path) ? "bottom-28 sm:bottom-28" : "bottom-4 sm:bottom-5", !smallOn(path) && "sm:pr-4", "fixed right-4 z-50 flex items-center gap-2 rounded-full bg-primary p-1.5 text-sm font-medium text-primary-foreground shadow-lg shadow-primary/30 transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none sm:right-5 print:hidden")}>
          <AgentAvatar agent={ADA.avatar} icon className="size-9 ring-2 ring-primary-foreground/80" />
          {!smallOn(path) && <span className="hidden sm:inline">Ask Ada</span>}
        </button>
      )}
      {/* Kept mounted after the first open, so closing and opening again keeps the conversation and any answer in progress. */}
      {mounted && (
        <div hidden={!open}>
          <Suspense fallback={null}>
            <AdaPanel open={open} onClose={close} />
          </Suspense>
        </div>
      )}
    </>
  );
}
