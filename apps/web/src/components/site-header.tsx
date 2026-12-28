import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/brand";
import { CookieChoicesButton } from "@/components/consent/cookie-notice";
import { SearchButton } from "@/components/search-button";
import { SiteMobileMenu } from "@/components/site-mobile-menu";
import { ThemeToggle } from "@/components/theme";
import { buttonVariants } from "@/components/ui/button";
import { getSessionUser } from "@/lib/auth/dal";
import { SOCIAL_LINKS } from "@/lib/social";
import { cn } from "@/lib/utils";

async function AuthActions() {
  const user = await getSessionUser();
  if (user) {
    return <Link href="/dashboard" className={buttonVariants({ size: "sm" })}>My learning</Link>;
  }
  return (
    <>
      {/* On phones "Start free" goes to the same sign-in page, so this one hides to leave room for the menu. */}
      <Link href="/login" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "hidden sm:inline-flex")}>Sign in</Link>
      <Link href="/login" className={buttonVariants({ size: "sm" })}>Start free</Link>
    </>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 print:hidden z-40 border-b border-border/60 bg-background/75 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-8">
          <Logo />
          <nav className="hidden items-center gap-6 text-sm text-muted-foreground sm:flex">
            <Link href="/courses" className="hover:text-foreground">Courses</Link>
            <Link href="/paths/applied-llm-engineering" className="hover:text-foreground">Learning paths</Link>
            <Link href="/careers" className="hover:text-foreground">Career help</Link>
            <Link href="/playground" className="hover:text-foreground">Playground</Link>
            <Link href="/news" className="hover:text-foreground">AI news</Link>
            {/* Only where there is room; smaller screens reach it from the playground page, the footer and the menu. */}
            <Link href="/practice" className="hidden hover:text-foreground lg:inline">Practice</Link>
          </nav>
        </div>
        <div className="flex items-center gap-1.5">
          <SearchButton />
          <ThemeToggle />
          <SiteMobileMenu />
          <Suspense fallback={<div className="h-8 w-28" />}>
            <AuthActions />
          </Suspense>
        </div>
      </div>
    </header>
  );
}

async function FooterAuthLink() {
  const user = await getSessionUser();
  return user
    ? <Link href="/dashboard" className="hover:text-foreground">My learning</Link>
    : <Link href="/login" className="hover:text-foreground">Sign in</Link>;
}

export function SiteFooter() {
  return (
    // pb-24 leaves room under the links for the floating "Ask Ada" button, so it never covers the last row.
    <footer className="mt-auto border-t print:hidden border-border/60">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 pt-8 pb-24 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <span>© Ship AI Academy · Built in India for working engineers</span>
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          <Link href="/courses" className="hover:text-foreground">Courses</Link>
          <Link href="/practice" className="hover:text-foreground">Coding practice</Link>
          <Link href="/news" className="hover:text-foreground">AI news</Link>
          <Link href="/certificates" className="hover:text-foreground">Verify a certificate</Link>
          <Link href="/terms" className="hover:text-foreground">Terms</Link>
          <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
          <Link href="/refunds" className="hover:text-foreground">Refunds</Link>
          <Link href="/contact" className="hover:text-foreground">Contact</Link>
          {SOCIAL_LINKS.map((s) => (
            <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">{s.name}</a>
          ))}
          {/* Shows only when an ad tag id is set: lets a visitor change their answer to the cookie notice. */}
          <CookieChoicesButton />
          <Suspense fallback={null}>
            <FooterAuthLink />
          </Suspense>
        </span>
      </div>
    </footer>
  );
}
