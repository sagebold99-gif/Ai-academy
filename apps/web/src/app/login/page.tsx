import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Logo } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { safeNextPath } from "@academy/shared/rbac";
import { LoginForm } from "./login-form";
import { enabledOAuthProviders, phoneSignInEnabled } from "@/lib/auth/providers";
import { loginErrorMessage, signInIntro } from "@/lib/auth/sign-in";

export const metadata: Metadata = { title: "Sign in" };

async function LoginContent({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : undefined);
  const err = loginErrorMessage(sp.error);
  const [providers, phone] = await Promise.all([enabledOAuthProviders(), phoneSignInEnabled()]);
  return (
    <>
      <p className="mb-4 text-sm text-muted-foreground">{signInIntro(providers, phone)} No passwords.</p>
      <LoginForm next={next} error={err} providers={providers} phone={phone} />
    </>
  );
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <main className="relative isolate flex flex-1 flex-col items-center justify-center gap-6 p-6">
      <div className="bg-grid absolute inset-0 -z-10" />
      <div className="absolute left-1/2 top-1/4 -z-10 h-72 w-[min(640px,90vw)] -translate-x-1/2 rounded-full bg-gradient-to-r from-indigo-500/25 via-violet-500/20 to-fuchsia-500/25 blur-3xl" />
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <Logo />
      <Card className="animate-fade-up w-full max-w-sm shadow-xl shadow-primary/5">
        <CardHeader>
          <CardTitle>Sign in to Ship AI Academy</CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<div className="h-56" />}>
            <LoginContent {...props} />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}
