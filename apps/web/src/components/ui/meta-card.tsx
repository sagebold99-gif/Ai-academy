import { cn } from "@/lib/utils";
import { Card } from "./card";

/** One labelled detail. Leave a detail out of the list rather than showing an empty value. */
export type Meta = { label: string; value: React.ReactNode };

/** Details as small labels with their values under them, in columns that fit the space. */
export function MetaList({ items, className }: { items: Meta[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-x-4 gap-y-3", className)}>
      {items.map((m) => (
        <div key={m.label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{m.label}</dt>
          <dd className="mt-0.5 text-sm font-medium break-words">{m.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One entry of an admin list: what it is on top, its text in the middle, its details as labels in the foot.
 * Used by Admin > Agent memory and Admin > Weekly plan; made for any admin page that lists records (docs/admin-cards.md).
 */
export function MetaCard({
  title, icon, badge, meta = [], actions, children, className,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  meta?: Meta[];
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("flex h-full flex-col overflow-hidden", className)}>
      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          {icon}
          <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 font-semibold leading-snug break-words">{title}</h3>
            {badge}
          </div>
        </div>
        {children}
      </div>
      {(meta.length > 0 || actions) && (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-t border-border bg-muted/50 px-4 py-3 sm:px-5">
          {meta.length > 0 && <MetaList items={meta} className="min-w-0 flex-1 basis-60" />}
          {actions}
        </div>
      )}
    </Card>
  );
}
