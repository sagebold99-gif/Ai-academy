import type { Metadata } from "next";
import { Suspense } from "react";
import { safeNextPath } from "@academy/shared/rbac";
import { FinishSignIn } from "./finish-sign-in";

export const metadata: Metadata = { title: "Signing in" };

async function Content({ searchParams }: PageProps<"/auth/link">) {
  const sp = await searchParams;
  return <FinishSignIn next={safeNextPath(typeof sp.next === "string" ? sp.next : undefined)} />;
}

/**
 * Where the email sign-in link lands. The session arrives after the # in the address, which only the
 * browser can read, so a small client component finishes the sign-in. Works in any browser or device.
 */
export default function AuthLinkPage(props: PageProps<"/auth/link">) {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Signing you in…</p>}>
        <Content {...props} />
      </Suspense>
    </main>
  );
}
