import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Logo } from "@/components/brand";
import { parseEmailLink } from "@/lib/auth/sign-in";
import { finishEmailSignIn } from "./actions";

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false } };

async function Content({ searchParams }: PageProps<"/auth/email">) {
  const link = parseEmailLink(await searchParams);
  if (!link) {
    return (
      <p className="text-sm text-muted-foreground">
        This sign-in link is incomplete. <Link href="/login" className="underline">Ask for a new one</Link>.
      </p>
    );
  }
  return (
    <form action={finishEmailSignIn} className="space-y-4">
      <input type="hidden" name="token_hash" value={link.tokenHash} />
      <input type="hidden" name="type" value={link.type} />
      <input type="hidden" name="next" value={link.next} />
      <p className="text-sm text-muted-foreground">Press the button to finish signing in on this device.</p>
      <Button type="submit" className="w-full">Sign in to Ship AI Academy</Button>
    </form>
  );
}

/**
 * Where the email sign-in link lands. Loading this page uses up nothing, so mail scanners that open every link
 * can't spend the one-time code. The token is spent only when the person presses the button.
 */
export default function AuthEmailPage(props: PageProps<"/auth/email">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6">
      <Logo />
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Finish signing in</CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<div className="h-24" />}>
            <Content {...props} />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}
