import { ChevronDown } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

/** A panel that opens to a form. Closed unless `open` is set. */
export function Panel({ title, hint, open, children }: { title: string; hint: string; open?: boolean; children: React.ReactNode }) {
  return (
    <Card>
      <details className="group" open={open}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block font-semibold">{title}</span>
            <span className="block text-sm text-muted-foreground">{hint}</span>
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <CardContent className="pt-1">{children}</CardContent>
      </details>
    </Card>
  );
}
