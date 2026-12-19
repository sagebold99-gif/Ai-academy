"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { seg: "", label: "Curriculum" },
  { seg: "/details", label: "Details" },
  { seg: "/live", label: "Live sessions" },
  { seg: "/assignments", label: "Assignments" },
  { seg: "/exams", label: "Exams" },
  { seg: "/grading", label: "Grading" },
  { seg: "/learners", label: "Learners" },
] as const;

export function CourseTabs({ base }: { base: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Course sections" className="flex gap-1 overflow-x-auto border-b border-border">
      {TABS.map((t) => {
        const href = base + t.seg;
        const active = t.seg === "" ? pathname === base || pathname.startsWith(base + "/lessons") : pathname.startsWith(href);
        return (
          <Link key={t.seg} href={href} aria-current={active ? "page" : undefined}
            className={cn("whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
              active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
