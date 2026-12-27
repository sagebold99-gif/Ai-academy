"use client";
import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/courses", label: "Courses" },
  { href: "/paths/applied-llm-engineering", label: "Learning paths" },
  { href: "/careers", label: "Career help" },
  { href: "/playground", label: "Coding playground" },
  { href: "/practice", label: "Coding practice" },
  { href: "/news", label: "AI news" },
  { href: "/certificates", label: "Verify a certificate" },
] as const;

/**
 * Phone-width menu for the public header (bug B9): the inline links are hidden below the sm breakpoint.
 * It closes when a link is tapped. It doesn't read the current path, so public pages stay prerendered.
 */
export function SiteMobileMenu() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="site-mobile-menu"
        onClick={() => setOpen((o) => !o)} className="grid size-9 place-items-center rounded-md hover:bg-accent sm:hidden">
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      <nav id="site-mobile-menu" aria-label="Site"
        className={cn("fixed inset-x-0 top-16 z-40 border-b border-border bg-background p-4 shadow-xl sm:hidden", open ? "animate-fade-up" : "hidden")}>
        <ul className="flex flex-col gap-1">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} onClick={() => setOpen(false)}
                className="block rounded-lg px-3 py-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
