// Unsent text kept in this browser while someone types (localStorage only; there is no notes table to sync to).
// Keyed by user, page and field so two people on one computer, or two forms on one page, never share a draft.
// Pure apart from the storage calls, which never throw (private windows and full storage just skip saving).

export const DRAFT_PREFIX = "aa:draft:v1:";
/** Drafts older than this are dropped when read. */
export const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
export const DRAFT_DEBOUNCE_MS = 800;

export type DraftRef = { userId: string; page: string; field: string };

export const draftKey = ({ userId, page, field }: DraftRef) => `${DRAFT_PREFIX}${userId}:${page}:${field}`;

type Stored = { v: string; at: number };

function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

/** The saved draft, or null when there is none, it is too old or it can't be read. */
export function readDraft(key: string, now = Date.now()): string | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Stored>;
    if (typeof d.v !== "string" || typeof d.at !== "number") return null;
    if (now - d.at > DRAFT_MAX_AGE_MS) { s.removeItem(key); return null; }
    return d.v;
  } catch {
    return null;
  }
}

/** Saves the text; an empty text removes the draft. Returns false when the browser wouldn't store it. */
export function writeDraft(key: string, value: string, now = Date.now()): boolean {
  const s = storage();
  if (!s) return false;
  try {
    if (value.trim() === "") s.removeItem(key);
    else s.setItem(key, JSON.stringify({ v: value, at: now } satisfies Stored));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key: string): void {
  try { storage()?.removeItem(key); } catch { /* nothing to clear */ }
}
