"use client";
import { unstable_isUnrecognizedActionError as isStaleAction } from "next/navigation";
import { Button } from "@/components/ui/button";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // A button or form from a page opened before the last deploy: only a reload brings the new page.
  const stale = isStaleAction(error);
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-lg font-semibold">{stale ? "This page is out of date" : "Something went wrong"}</p>
      <p className="max-w-md text-sm text-muted-foreground">
        {stale
          ? "The site was updated after you opened this page, so your last change was not saved. Reload the page and do it again."
          : "The error has been logged. Try again, and if it keeps happening check that the database is reachable."}
      </p>
      <Button onClick={stale ? () => window.location.reload() : reset}>{stale ? "Reload the page" : "Try again"}</Button>
    </main>
  );
}
