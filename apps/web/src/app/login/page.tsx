import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Logo } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { safeNextPath } from "@academy/shared/rbac";
import { LoginForm } from "./login-form";
import { oauthProviderEnabled } from "@/lib/auth/providers";
import { loginErrorMessage } from "@/lib/auth/sign-in";

export const metadata: Metadata = { title: "Sign in" };

async function LoginContent({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : undefined);
  const err = loginErrorMessage(sp.error);
  const googleEnabled = await oauthProviderEnabled("google");
  return (
    <>
      <p className="mb-4 text-sm text-muted-foreground">
        {googleEnabled ? "Google or an email sign-in link." : "We email you a sign-in link."} No passwords.
      </p>
      <LoginForm next={next} error={err} googleEnabled={googleEnabled} />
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
          <CardTitle>Sign in to AI Academy</CardTitle>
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
