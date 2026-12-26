import { Fragment, isValidElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Calc, Checklist, Practice, Scenario } from "@/components/lms/lesson-blocks";
import { Scene } from "@/components/lms/scene";
import { VideoQuiz } from "@/components/lms/video-quiz";
import { isBlockKind, parseBlock } from "@/lib/lms/blocks";
import { cn } from "@/lib/utils";

/** Turns a fenced `scenario`, `scene`, `videoquiz`, `practice`, `calc` or `checklist` block into its interactive version; null for ordinary code. */
function interactive(children: ReactNode): ReactNode {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return null;
  const { className, children: source } = children.props;
  const kind = /language-(\w+)/.exec(className ?? "")?.[1];
  if (!kind || !isBlockKind(kind) || typeof source !== "string") return null;
  const block = parseBlock(kind, source);
  if (!block) return null;
  const md = (text: string) => (text ? <Markdown className="block-prose">{text}</Markdown> : null);
  switch (block.kind) {
    case "scenario":
      return <Scenario title={block.title} body={md(block.body)} question={block.question}
        options={block.options.map((o) => ({ ...o, feedback: md(o.feedback) }))} />;
    case "scene":
      return <Scene title={block.title} transcript={md(block.body)} question={block.question} src={block.src} ask={block.ask} reply={block.reply}
        options={block.options.map((o) => ({ ...o, feedback: md(o.feedback) }))} />;
    case "videoquiz":
      return <VideoQuiz title={block.title} src={block.src} poster={block.poster}
        cues={block.cues.map((c) => ({ ...c, options: c.options.map((o) => ({ ...o, feedback: md(o.feedback) })) }))} />;
    case "practice":
      return <Practice title={block.title} body={md(block.body)} answer={md(block.answer)} />;
    case "checklist":
      return <Checklist title={block.title} items={block.items.map((item, i) => <Fragment key={i}>{md(item)}</Fragment>)} />;
    case "calc":
      return <Calc block={block} body={md(block.body)} />;
  }
}

/** Renders trusted-author markdown. Raw HTML is NOT enabled (no rehype-raw), so content can't inject markup. */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("lesson-prose prose prose-neutral max-w-none dark:prose-invert prose-headings:tracking-tight prose-a:font-medium prose-table:text-sm", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          a: ({ href, children }) => {
            const external = href?.startsWith("http");
            return <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{children}</a>;
          },
          pre: ({ children }) => interactive(children) ?? <pre className="overflow-x-auto p-4 text-[13px] leading-relaxed">{children}</pre>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
