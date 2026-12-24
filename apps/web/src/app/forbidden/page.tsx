import { Suspense } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { getSessionUser } from "@/lib/auth/dal";
import { forbiddenCopy } from "@/lib/auth/forbidden";

async function ForbiddenDetails({ searchParams }: PageProps<"/forbidden">) {
  const sp = await searchParams;
  const user = await getSessionUser();
  const copy = forbiddenCopy({
    next: typeof sp.next === "string" ? sp.next : null,
    email: user?.email ?? null,
    roles: user?.roles ?? [],
  });
  return (
    <>
      <p className="max-w-md text-sm text-muted-foreground">
        {copy.signedInAs ? <>{copy.signedInAs} </> : null}
        {copy.needs}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {user ? (
          <form action="/auth/signout" method="post">
            {copy.next ? <input type="hidden" name="next" value={copy.next} /> : null}
            <Button>Sign in with another account</Button>
          </form>
        ) : null}
        <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>Back to dashboard</Link>
      </div>
    </>
  );
}

export default function Forbidden(props: PageProps<"/forbidden">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="font-mono text-sm text-muted-foreground">403</p>
      <h1 className="text-2xl font-semibold">You don&apos;t have access to that page</h1>
      <Suspense fallback={<div className="h-20" />}>
        <ForbiddenDetails {...props} />
      </Suspense>
    </main>
  );
}
