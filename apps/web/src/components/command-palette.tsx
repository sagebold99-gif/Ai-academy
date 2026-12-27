"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, CornerDownLeft, FileText, History, LayoutGrid, Search } from "lucide-react";
import type { AppRole } from "@academy/shared/roles";
import {
  indexItems, pagesFor, parseRecent, pushRecent, RECENT_KEY, search,
  type PaletteItem, type PaletteKind, type SearchIndex,
} from "@/lib/command-palette";
import { cn } from "@/lib/utils";

/** Any part of the page can open the palette by sending this event (the header buttons do). */
export const OPEN_PALETTE_EVENT = "aa:open-palette";
export const openPalette = () => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));

/** Not during an exam: the palette would be a way to leave the exam page (same rule as Ada). */
const hiddenOn = (path: string) => /^\/dashboard\/exams\/[^/]+/.test(path);

const ICON: Record<PaletteKind, typeof Search> = { page: LayoutGrid, course: BookOpen, lesson: FileText };

function readRecent(): PaletteItem[] {
  try { return parseRecent(localStorage.getItem(RECENT_KEY)); } catch { return []; }
}

/**
 * Ctrl+K / Cmd+K search across courses, modules, lessons and the main pages. Mounted once in the root layout.
 * The course index (titles only) and the person's roles load the first time it opens, never before.
 */
export function CommandPalette() {
  const path = usePathname() ?? "/";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [roles, setRoles] = useState<AppRole[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [recent, setRecent] = useState<PaletteItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const loaded = useRef(false);
  const listId = useId();
  const blocked = hiddenOn(path);

  const show = useCallback(() => {
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRecent(readRecent());
    setQuery("");
    setActive(0);
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => returnTo.current?.focus());
  }, []);

  // Ctrl+K / Cmd+K anywhere, and the open event from the header buttons.
  useEffect(() => {
    if (blocked) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        // The code editor uses Ctrl+K for its own shortcuts (Ctrl+K Ctrl+C comments a line): leave those alone.
        if (e.defaultPrevented || (e.target instanceof Element && e.target.closest(".monaco-editor"))) return;
        e.preventDefault();
        if (open) close(); else show();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, show);
    };
  }, [blocked, open, show, close]);

  // Load the index and the roles on first open.
  useEffect(() => {
    if (!open || loaded.current) return;
    loaded.current = true;
    fetch("/api/search-index")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: SearchIndex) => setIndex(d))
      .catch(() => { loaded.current = false; setFailed(true); });
    fetch("/api/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { roles?: AppRole[] } | null) => setRoles(d?.roles ?? null))
      .catch(() => setRoles(null));
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const all = useMemo(() => [...pagesFor(roles), ...(index ? indexItems(index) : [])], [roles, index]);
  const { results, recentCount } = useMemo(() => {
    if (query.trim()) return { results: search(query, all), recentCount: 0 };
    // No query: recent first (a page only while the person may still open it), then the main pages.
    const pages = pagesFor(roles);
    const allowedPages = new Set(pages.map((p) => p.id));
    const rec = recent.filter((r) => r.kind !== "page" || allowedPages.has(r.id));
    const seen = new Set(rec.map((r) => r.id));
    return { results: [...rec, ...pages.filter((p) => !seen.has(p.id)).slice(0, 8)], recentCount: rec.length };
  }, [query, all, recent, roles]);

  // Keep the highlighted option in view.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = useCallback((item: PaletteItem) => {
    const next = pushRecent(readRecent(), { id: item.id, kind: item.kind, title: item.title, hint: item.hint, href: item.href });
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode: no recent list */ }
    setOpen(false);
    router.push(item.href);
  }, [router]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (results.length ? (a + 1) % results.length : 0)); return; }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (results.length ? (a - 1 + results.length) % results.length : 0)); return; }
    if (e.key === "Home" && e.ctrlKey) { e.preventDefault(); setActive(0); return; }
    if (e.key === "End" && e.ctrlKey) { e.preventDefault(); setActive(Math.max(0, results.length - 1)); return; }
    if (e.key === "Enter") {
      const item = results[active];
      if (item) { e.preventDefault(); go(item); }
      return;
    }
    // Focus trap: Tab stays inside the dialog.
    if (e.key === "Tab") {
      const nodes = dialogRef.current?.querySelectorAll<HTMLElement>("input, button:not([tabindex='-1'])");
      if (!nodes || nodes.length === 0) return;
      const first = nodes[0]!;
      const last = nodes[nodes.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  if (!open || blocked) return null;
  const activeItem = results[active];
  const optionId = (i: number) => `${listId}-opt-${i}`;

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 p-3 pt-[12vh] backdrop-blur-[2px] print:hidden"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Search courses, lessons and pages" onKeyDown={onKeyDown}
        className="flex max-h-[70vh] w-full max-w-xl animate-fade-up flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input ref={inputRef} type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={activeItem ? optionId(active) : undefined} aria-label="Search"
            value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            placeholder="Search courses, lessons and pages…" autoComplete="off" spellCheck={false}
            className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm" />
          <button type="button" onClick={close}
            className="rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Esc
          </button>
        </div>

        <ul id={listId} ref={listRef} role="listbox" aria-label="Results" className="flex-1 overflow-y-auto p-1.5">
          {results.map((item, i) => {
            const Icon = i < recentCount ? History : ICON[item.kind];
            return (
              <li key={`${item.id}-${i}`} id={optionId(i)} role="option" aria-selected={i === active} data-index={i}
                onMouseMove={() => setActive(i)} onClick={() => go(item)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm", i === active ? "bg-primary/10 text-foreground" : "text-muted-foreground")}>
                <Icon className={cn("size-4 shrink-0", i === active && "text-primary")} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{item.title}</span>
                  {item.hint && <span className="block truncate text-xs">{item.hint}</span>}
                </span>
                {i === active && <CornerDownLeft className="size-3.5 shrink-0 opacity-60" aria-hidden />}
              </li>
            );
          })}
          {results.length === 0 && (
            <li role="presentation" className="px-3 py-8 text-center text-sm text-muted-foreground">
              {index || failed ? `Nothing matches "${query.trim()}".` : "Loading courses…"}
            </li>
          )}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
          <span>{query.trim() ? `${results.length} result${results.length === 1 ? "" : "s"}` : recentCount ? "Recent and main pages" : "Main pages. Type to search lessons."}</span>
          <span className="hidden sm:inline">↑ ↓ to move · Enter to open · Esc to close</span>
        </div>
        {failed && !index && <p className="px-3 pb-2 text-[11px] text-muted-foreground" role="status">Courses could not load. Pages still work.</p>}
      </div>
    </div>
  );
}
