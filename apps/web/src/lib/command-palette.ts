// The Ctrl+K command palette's data: what can be searched, how a query matches, and the recent list. Pure and
// client-safe so it is tested on its own (tests/command-palette.test.ts); the dialog is
// src/components/command-palette.tsx and the course index comes from /api/search-index.
import { canAccess, isProtectedPath } from "@academy/shared/rbac";
import type { AppRole } from "@academy/shared/roles";

/** Published courses with their modules and lesson titles. Titles only: never lesson content. */
export type SearchIndex = {
  courses: { slug: string; title: string; modules: { title: string; lessons: { slug: string; title: string }[] }[] }[];
};

export type PaletteKind = "page" | "course" | "lesson";
export type PaletteItem = { id: string; kind: PaletteKind; title: string; hint?: string; href: string; keywords?: string };

/** Main pages. Each shows only to people who may open it (same rule as the sidebar), signed-in pages only when signed in. */
export const PAGES: readonly { href: string; title: string; keywords?: string }[] = [
  { href: "/dashboard", title: "My learning", keywords: "dashboard home progress" },
  { href: "/courses", title: "Explore courses", keywords: "catalog browse" },
  { href: "/paths/applied-llm-engineering", title: "Learning path", keywords: "applied llm engineering" },
  { href: "/playground", title: "Code playground", keywords: "python javascript sql postgres run code" },
  { href: "/practice", title: "Coding practice", keywords: "hackerrank leetcode codeforces codewars deep-ml kaggle numpy pandas interview problems" },
  { href: "/dashboard/coding", title: "Coding profile", keywords: "hackerrank codeforces codewars username certificate" },
  { href: "/news", title: "AI news", keywords: "updates stories" },
  { href: "/careers", title: "Career help", keywords: "jobs resume soft skills" },
  { href: "/certificates", title: "Verify a certificate", keywords: "check id" },
  { href: "/profile", title: "Profile", keywords: "account name settings" },
  { href: "/dashboard/certificates", title: "My certificates" },
  { href: "/dashboard/orders", title: "Orders and invoices", keywords: "receipts payments billing" },
  { href: "/dashboard/sessions", title: "1:1 sessions", keywords: "mentor review" },
  { href: "/dashboard/help", title: "Help", keywords: "support question" },
  { href: "/instructor", title: "Course builder", keywords: "instructor teach" },
  { href: "/instructor/batches", title: "My batches", keywords: "instructor students cohort live classes" },
  { href: "/affiliate", title: "Affiliate", keywords: "referral earn" },
  { href: "/admin", title: "Admin overview" },
  { href: "/admin/inbox", title: "Admin inbox" },
  { href: "/admin/approvals", title: "Approvals" },
  { href: "/admin/approvals/handed-over", title: "Handed over", keywords: "agents responsibilities switches automatic delegate" },
  { href: "/admin/operations", title: "Operations", keywords: "onboarding payments mailbox email automatic replies" },
  { href: "/admin/week", title: "Week review" },
  { href: "/admin/help", title: "Help requests" },
  { href: "/admin/coding", title: "Coding tests", keywords: "assessment marking sandbox hidden tests" },
  { href: "/admin/reviews", title: "Course reviews" },
  { href: "/admin/discussions", title: "Course questions" },
  { href: "/admin/sessions", title: "1:1 session requests" },
  { href: "/admin/team", title: "Agent team" },
  { href: "/admin/activity", title: "Agent activity", keywords: "observability hand-offs trace monitoring stuck agents" },
  { href: "/admin/memory", title: "Agent memory" },
  { href: "/admin/plan", title: "Weekly plan" },
  { href: "/admin/learning", title: "Learning team" },
  { href: "/admin/courses", title: "Admin courses" },
  { href: "/admin/batches", title: "Student batches", keywords: "cohort group students seats instructor" },
  { href: "/admin/users", title: "Users and roles" },
  { href: "/admin/billing", title: "Billing", keywords: "gst coupons orders" },
  { href: "/admin/campaigns", title: "Campaigns", keywords: "offers discounts occasions calendar sale" },
  { href: "/admin/referrals", title: "Referrals and payouts" },
  { href: "/admin/content", title: "Content", keywords: "news videos brand research" },
  { href: "/admin/search", title: "Search numbers", keywords: "google search console seo clicks impressions keywords" },
  { href: "/admin/audit", title: "Audit log" },
];

/** `roles` is null when nobody is signed in. */
export function pagesFor(roles: readonly AppRole[] | null): PaletteItem[] {
  return PAGES.filter((p) => (roles ? canAccess(p.href, roles) : !isProtectedPath(p.href))).map((p) => ({
    id: `page:${p.href}`, kind: "page", title: p.title, href: p.href, keywords: p.keywords,
  }));
}

export function indexItems(index: SearchIndex): PaletteItem[] {
  return index.courses.flatMap((c) => [
    { id: `course:${c.slug}`, kind: "course" as const, title: c.title, hint: "Course", href: `/courses/${c.slug}` },
    ...c.modules.flatMap((m) => m.lessons.map((l) => ({
      id: `lesson:${c.slug}/${l.slug}`, kind: "lesson" as const, title: l.title, hint: `${c.title} · ${m.title}`,
      href: `/learn/${c.slug}/${l.slug}`,
    }))),
  ]);
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/**
 * How well `query` matches `item`, or 0 for no match. Fuzzy-ish: every word of the query must appear somewhere in
 * the title, hint or keywords (as a substring); a title that starts with the query, or words that start words,
 * rank higher. An empty query matches everything with score 1.
 */
export function score(query: string, item: Pick<PaletteItem, "title" | "hint" | "keywords" | "kind">): number {
  const q = norm(query).trim();
  if (!q) return 1;
  const title = norm(item.title);
  const all = `${title} ${norm(item.hint ?? "")} ${norm(item.keywords ?? "")}`;
  let s = 0;
  for (const word of q.split(/\s+/)) {
    const at = all.indexOf(word);
    if (at < 0) return 0;
    const inTitle = title.indexOf(word);
    s += inTitle >= 0 ? 4 : 1;
    if (inTitle === 0 || (inTitle > 0 && /[^a-z0-9]/.test(title[inTitle - 1]!))) s += 2;
  }
  if (title.startsWith(q)) s += 6;
  if (title === q) s += 10;
  // Pages and courses before lessons when the match is as good.
  s += item.kind === "lesson" ? 0 : 0.5;
  return s;
}

/** The best `limit` matches, best first; ties keep their original order. */
export function search(query: string, items: PaletteItem[], limit = 30): PaletteItem[] {
  return items
    .map((item, i) => ({ item, i, s: score(query, item) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}

// ---------------------------------------------------------------------------
// Recent items (this browser only)
// ---------------------------------------------------------------------------

export const RECENT_KEY = "aa:palette:recent:v1";
export const RECENT_MAX = 8;

/** Puts `item` first, drops a repeat of it and keeps the newest RECENT_MAX. */
export function pushRecent(list: PaletteItem[], item: PaletteItem): PaletteItem[] {
  return [item, ...list.filter((r) => r.id !== item.id)].slice(0, RECENT_MAX);
}

/** Reads the stored list, ignoring anything that isn't a same-site link (the store is only ever written by us). */
export function parseRecent(raw: string | null): PaletteItem[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((r): r is PaletteItem =>
      !!r && typeof r === "object" && typeof r.id === "string" && typeof r.title === "string" &&
      typeof r.href === "string" && r.href.startsWith("/") && !r.href.startsWith("//") &&
      (r.kind === "page" || r.kind === "course" || r.kind === "lesson"),
    ).slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}
