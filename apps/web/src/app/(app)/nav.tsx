"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
// One icon per line, in A to Z order, so two PRs that each add a menu item don't edit the same line
// (docs/pr-workflow.md, "Adding a menu item").
import {
  Activity,
  Award,
  BadgePercent,
  BookOpen,
  Bot,
  Brain,
  CalendarDays,
  CircleHelp,
  ClipboardCheck,
  Code2,
  Compass,
  GraduationCap,
  Handshake,
  Inbox,
  IndianRupee,
  LayoutDashboard,
  LibraryBig,
  LifeBuoy,
  ListChecks,
  Menu,
  MessagesSquare,
  Newspaper,
  Receipt,
  School,
  ScrollText,
  Search,
  Share2,
  ShieldCheck,
  SquareTerminal,
  Star,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  Workflow,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { canAccess } from "@academy/shared/rbac";
import type { AppRole } from "@/lib/database.types";

const SECTIONS = [
  {
    label: "Learn",
    items: [
      { href: "/dashboard", label: "My learning", icon: LayoutDashboard },
      { href: "/dashboard/certificates", label: "Certificates", icon: Award },
      { href: "/dashboard/sessions", label: "1:1 sessions", icon: Handshake },
      { href: "/dashboard/orders", label: "Orders", icon: Receipt },
      { href: "/dashboard/coding", label: "Coding profile", icon: Code2 },
      { href: "/playground", label: "Code playground", icon: SquareTerminal },
      { href: "/courses", label: "Explore courses", icon: Compass },
      { href: "/paths/applied-llm-engineering", label: "Learning path", icon: BookOpen },
    ],
  },
  {
    label: "Teach",
    items: [
      { href: "/instructor", label: "Course builder", icon: GraduationCap },
      { href: "/instructor/batches", label: "My batches", icon: UsersRound },
    ],
  },
  {
    label: "Earn",
    items: [
      { href: "/affiliate", label: "Affiliate", icon: Share2 },
    ],
  },
  {
    label: "Account",
    items: [
      { href: "/profile", label: "Profile", icon: UserRound },
      { href: "/dashboard/help", label: "Help", icon: CircleHelp },
    ],
  },
  {
    label: "Admin",
    items: [
      { href: "/admin", label: "Overview", icon: ShieldCheck, exact: true },
      { href: "/admin/inbox", label: "Inbox", icon: Inbox },
      { href: "/admin/approvals", label: "Approvals", icon: ClipboardCheck },
      { href: "/admin/operations", label: "Operations", icon: Workflow },
      { href: "/admin/week", label: "Week review", icon: ListChecks },
      { href: "/admin/help", label: "Help requests", icon: LifeBuoy },
      { href: "/admin/reviews", label: "Course reviews", icon: Star },
      { href: "/admin/discussions", label: "Course questions", icon: MessagesSquare },
      { href: "/admin/sessions", label: "1:1 sessions", icon: Handshake },
      { href: "/admin/team", label: "Agent team", icon: Bot },
      { href: "/admin/activity", label: "Agent activity", icon: Activity },
      { href: "/admin/memory", label: "Agent memory", icon: Brain },
      { href: "/admin/plan", label: "Weekly plan", icon: CalendarDays },
      { href: "/admin/learning", label: "Learning team", icon: School },
      { href: "/admin/courses", label: "Courses", icon: LibraryBig },
      { href: "/admin/batches", label: "Student batches", icon: UsersRound },
      { href: "/admin/coding", label: "Coding tests", icon: Code2 },
      { href: "/admin/users", label: "Users & roles", icon: Users },
      { href: "/admin/billing", label: "Billing", icon: IndianRupee },
      { href: "/admin/campaigns", label: "Campaigns", icon: BadgePercent },
      { href: "/admin/referrals", label: "Referrals & payouts", icon: Wallet },
      { href: "/admin/content", label: "Content", icon: Newspaper },
      { href: "/admin/search", label: "Search numbers", icon: Search },
      { href: "/admin/audit", label: "Audit log", icon: ScrollText },
    ],
  },
] as const;

export function Nav({ roles }: { roles: AppRole[] }) {
  const pathname = usePathname();
  // Every item the person can see, across sections, so /dashboard/help doesn't also light up /dashboard.
  const all = SECTIONS.flatMap((s) => s.items.filter((i) => canAccess(i.href, roles)).map((i) => i.href as string));
  return (
    <nav className="flex flex-col gap-5">
      {SECTIONS.map((s) => {
        const items = s.items.filter((i) => canAccess(i.href, roles));
        if (items.length === 0) return null;
        return (
          <div key={s.label} className="flex flex-col gap-0.5">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">{s.label}</p>
            {items.map(({ href, label, icon: Icon, ...rest }) => {
              const hit = (h: string) => pathname === h || pathname.startsWith(h + "/");
              // The longest matching item wins, so /dashboard/certificates doesn't also light up /dashboard.
              const active = "exact" in rest ? pathname === href : hit(href) && !all.some((o) => o.length > href.length && hit(o));
              return (
                <Link key={href} href={href} aria-current={active ? "page" : undefined}
                  className={cn("flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
                    active && "bg-primary/10 font-medium text-primary hover:bg-primary/15 hover:text-primary")}>
                  <Icon className="size-4" />
                  {label}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

/** Mobile: slide-down sheet, closes on navigation. */
export function MobileNavToggle({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the sheet after client navigation
  useEffect(() => setOpen(false), [pathname]);
  return (
    <>
      <button type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="grid size-9 place-items-center rounded-md hover:bg-accent md:hidden">
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      <div className={cn("fixed inset-x-0 top-14 z-40 max-h-[calc(100vh-3.5rem)] overflow-y-auto border-b border-border bg-background p-4 shadow-xl md:hidden",
        open ? "animate-fade-up" : "hidden")}>
        {children}
      </div>
    </>
  );
}
