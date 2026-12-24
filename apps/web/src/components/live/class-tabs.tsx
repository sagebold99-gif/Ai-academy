"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";

/** Simple tabs. A panel mounts the first time it is opened and then stays mounted, so a running notebook keeps its output. */
export function ClassTabs({ tabs }: { tabs: { id: string; label: string; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  const [opened, setOpened] = useState<Set<string>>(() => new Set(tabs[0] ? [tabs[0].id] : []));
  if (tabs.length === 0) return null;
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={active === t.id}
            onClick={() => {
              setActive(t.id);
              setOpened((s) => new Set(s).add(t.id));
            }}
            className={cn(
              "-mb-px max-w-56 truncate border-b-2 px-3 py-2 text-sm",
              active === t.id ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) =>
        opened.has(t.id) ? (
          <div key={t.id} role="tabpanel" hidden={active !== t.id}>
            {t.content}
          </div>
        ) : null,
      )}
    </div>
  );
}
