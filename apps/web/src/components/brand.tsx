import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * The Prompt Sail mark: the terminal prompt ">_" drawn as a sailboat (code you ship), the prompt in saffron gold.
 * Same shapes as public/brand/prompt-sail-tile.svg and app/icon.svg; see docs/brand.md.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="14" fill="#4F46E5" />
      <g transform="translate(8.32 8.32) scale(0.74)" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 10 L41 25.5 L19 41" stroke="#F4A51C" strokeWidth="7.5" />
        <path d="M9 47 H55 L49.5 55 H14.5 Z" fill="#fff" stroke="#fff" strokeWidth="2" />
      </g>
    </svg>
  );
}

export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link
      href={href}
      aria-label="Ship AI Academy"
      className={cn("group inline-flex items-center gap-2 tracking-tight", className)}
    >
      <LogoMark className="size-7 shrink-0 transition-transform group-hover:-translate-y-0.5" />
      <span className="whitespace-nowrap">
        <span className="font-bold">Ship AI</span>
        {/* On the narrowest phones the header has no room for the full name, so "Academy" shows from 400px up. */}
        <span className="hidden font-medium text-muted-foreground min-[400px]:inline"> Academy</span>
      </span>
    </Link>
  );
}
