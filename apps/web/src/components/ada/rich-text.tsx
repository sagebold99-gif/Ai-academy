import Link from "next/link";
import { Fragment, type ReactNode } from "react";

// A small, safe renderer for Ada's answers: paragraphs, bullet and numbered lists, **bold**, `code` and links.
// Only links to pages on this site ("/..." but not "//...") become links; any other link shows as plain text,
// because model text is never trusted to send people elsewhere. No HTML is ever rendered.

/** True for a same-site path. Exported for tests. */
export function isSitePath(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\") && !/[\s<>"']/.test(href);
}

const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\))/g;

function inline(text: string, onLink?: () => void): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={i} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) {
      const [, label, href] = link;
      return isSitePath(href)
        ? <Link key={i} href={href} onClick={onLink} className="font-medium text-primary underline underline-offset-2 hover:no-underline">{label}</Link>
        : <Fragment key={i}>{label}</Fragment>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] };

/** Splits text into paragraphs and lists. Exported for tests. */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const last = out.at(-1);
    if (bullet || num) {
      const kind = bullet ? "ul" : "ol";
      const item = (bullet ?? num)![1];
      if (last && last.kind === kind) last.items.push(item);
      else out.push({ kind, items: [item] });
    } else if (!line.trim()) {
      if (last && !(last.kind === "p" && last.lines.length === 0)) out.push({ kind: "p", lines: [] });
    } else if (last && last.kind === "p") {
      last.lines.push(line.trim());
    } else {
      out.push({ kind: "p", lines: [line.trim()] });
    }
  }
  return out.filter((b) => (b.kind === "p" ? b.lines.length > 0 : b.items.length > 0));
}

export function RichText({ text, onLink }: { text: string; onLink?: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      {blocks(text).map((b, i) => {
        if (b.kind === "p") return <p key={i}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l, onLink)}</Fragment>)}</p>;
        const List = b.kind;
        return (
          <List key={i} className={List === "ul" ? "ml-4 list-disc space-y-1" : "ml-4 list-decimal space-y-1"}>
            {b.items.map((it, j) => <li key={j}>{inline(it, onLink)}</li>)}
          </List>
        );
      })}
    </div>
  );
}
