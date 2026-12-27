"use client";
import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { readDocx, type DocBlock, type DocParagraph, type DocRun } from "@/lib/office/docx";
import type { OfficeImage } from "@/lib/office/package";
import { readPptx, type Box, type Deck, type Slide, type SlideItem, type SlideParagraph } from "@/lib/office/pptx";
import { OfficeFileError, ZipFile } from "@/lib/office/zip";
import { cn } from "@/lib/utils";

/**
 * A Word or PowerPoint file inside the page. The browser reads the file itself (lib/office), so it goes to no other
 * company's viewer. It is a simple view: the original is one press away for exact layout, charts and animations.
 */
export type OfficeFormat = "docx" | "pptx";
type Loaded = { zip: ZipFile } & ({ format: "docx"; blocks: DocBlock[] } | { format: "pptx"; deck: Deck });

const Zip = createContext<ZipFile | null>(null);

/** A picture from inside the file, as a temporary address that is given back when it leaves the page. */
function Picture({ image, alt, className, style }: { image: OfficeImage; alt: string; className?: string; style?: CSSProperties }) {
  const zip = useContext(Zip);
  const [src, setSrc] = useState<string | null>(null);
  const { part, type } = image;
  useEffect(() => {
    let live = true;
    let url: string | null = null;
    zip?.bytes(part).then((b) => {
      if (!live || !b) return;
      url = URL.createObjectURL(new Blob([b], { type }));
      setSrc(url);
    }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [zip, part, type]);
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element -- a picture from inside the opened file
  return <img src={src} alt={alt} className={className} style={style} />;
}

function Link({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="underline">{children}</a>;
}

// ---------------------------------------------------------------- Word

const HEADINGS = ["h2", "h3", "h4", "h5", "h6", "h6"] as const;
const HEADING_SIZE = [20, 16, 14, 12, 11, 11];

function DocText({ run }: { run: Extract<DocRun, { kind: "text" }> }) {
  const Tag = run.raise ?? "span";
  const text = (
    <Tag
      className={cn(run.code && "font-mono")}
      style={{
        fontWeight: run.bold ? 700 : undefined, fontStyle: run.italic ? "italic" : undefined, color: run.color,
        textDecoration: [run.underline && "underline", run.strike && "line-through"].filter(Boolean).join(" ") || undefined,
        fontSize: run.size && !run.raise ? `${run.size / 11}rem` : undefined, whiteSpace: "pre-wrap",
      }}
    >
      {run.text}
    </Tag>
  );
  return run.link ? <Link href={run.link}>{text}</Link> : text;
}

function DocPara({ p }: { p: DocParagraph }) {
  const Tag = p.heading ? HEADINGS[p.heading - 1]! : "p";
  const sized = p.runs.some((r) => r.kind === "text" && r.size);
  return (
    <Tag
      className={cn("min-h-[1.2em] break-words", p.heading ? "mt-3 font-semibold leading-tight" : "leading-relaxed", p.list && "flex gap-2")}
      style={{
        textAlign: p.align, marginLeft: p.list ? `${0.5 + p.list.level * 1.5}rem` : undefined,
        fontSize: p.heading && !sized ? `${HEADING_SIZE[p.heading - 1]! / 11}rem` : undefined,
      }}
    >
      {p.list && <span className="min-w-4 shrink-0 select-none text-right">{p.list.label}</span>}
      <span className={cn(p.list && "min-w-0")}>
        {p.runs.map((r, i) =>
          r.kind === "break" ? <br key={i} />
          : r.kind === "image" ? <Picture key={i} image={r.image} alt={r.alt} className="inline-block h-auto max-w-full" style={{ width: r.width }} />
          : <DocText key={i} run={r} />)}
      </span>
    </Tag>
  );
}

function DocBlocks({ blocks }: { blocks: DocBlock[] }) {
  return blocks.map((b, i) =>
    b.kind === "paragraph" ? <DocPara key={i} p={b} /> : (
      <div key={i} className="my-2 max-w-full overflow-x-auto">
        <table className="w-full border-collapse text-[0.95em]">
          <tbody>
            {b.rows.map((r, j) => (
              <tr key={j}>
                {r.cells.map((c, k) => (
                  <td key={k} colSpan={c.span > 1 ? c.span : undefined} className="border border-neutral-300 px-2 py-1 align-top"><DocBlocks blocks={c.blocks} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ));
}

function WordPage({ blocks, fill }: { blocks: DocBlock[]; fill: boolean }) {
  return (
    // White like the printed page, in dark mode too, because the file's own text colours expect it.
    <div tabIndex={0} aria-label="Document" role="region"
      className={cn("overflow-y-auto rounded-md border border-border bg-white text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", fill ? "h-[calc(100dvh-7rem)] min-h-80" : "max-h-[80dvh]")}>
      <div className="mx-auto flex max-w-3xl flex-col gap-2 px-5 py-6 sm:px-10 sm:py-10">
        {blocks.length === 0 ? <p>This document is empty.</p> : <DocBlocks blocks={blocks} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- PowerPoint

const pct = (n: number) => `${n * 100}%`;
const place = (b: Box): CSSProperties => ({
  position: "absolute", left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h), transform: b.turn ? `rotate(${b.turn}deg)` : undefined,
});

/** Text sizes follow the slide's width (cqw), so a slide reads the same on a phone and a projector. */
function SlideText({ paragraphs, unit }: { paragraphs: SlideParagraph[]; unit: number }) {
  const size = (points: number) => `${points * unit * 100}cqw`;
  return paragraphs.map((p, i) => {
    const first = p.runs[0]?.size ?? 18;
    return (
      <div key={i} style={{ textAlign: p.align, minHeight: size(first * 1.15), paddingLeft: size(p.level * 18 + (p.bullet ? first * 0.9 : 0)), marginBottom: size(first * 0.15), position: "relative" }}>
        {p.bullet && (
          <span aria-hidden style={{ display: "inline-block", width: size(first * 0.9), marginLeft: size(first * -0.9), fontSize: size(first), color: p.runs[0]?.color }}>{p.bullet}</span>
        )}
        {p.runs.map((r, j) => {
          const text = (
            <span style={{ fontSize: size(r.size), color: r.color || undefined, fontWeight: r.bold ? 700 : undefined, fontStyle: r.italic ? "italic" : undefined, textDecoration: r.underline ? "underline" : undefined, whiteSpace: "pre-wrap" }}>{r.text}</span>
          );
          return r.link ? <Link key={j} href={r.link}>{text}</Link> : <Fragment key={j}>{text}</Fragment>;
        })}
      </div>
    );
  });
}

function Item({ item, unit }: { item: SlideItem; unit: number }) {
  if (item.kind === "image") return <Picture image={item.image} alt={item.alt} style={place(item.box)} />;
  if (item.kind === "missing") {
    return (
      <div style={{ ...place(item.box), fontSize: `${14 * unit * 100}cqw` }} className="flex items-center justify-center border border-dashed border-neutral-400 bg-neutral-100 p-1 text-center text-neutral-700">
        {item.what} not shown here. Download the original to see it.
      </div>
    );
  }
  if (item.kind === "table") {
    return (
      <table style={{ ...place(item.box), borderCollapse: "collapse", tableLayout: "fixed" }}>
        <colgroup>{item.columns.map((w, i) => <col key={i} style={{ width: pct(w) }} />)}</colgroup>
        <tbody>
          {item.rows.map((r, i) => (
            <tr key={i}>
              {r.cells.map((c, j) => (
                <td key={j} colSpan={c.span > 1 ? c.span : undefined} style={{ background: c.fill ?? undefined, padding: `${4 * unit * 100}cqw ${7 * unit * 100}cqw`, verticalAlign: "top" }} className="border border-neutral-400/60">
                  <SlideText paragraphs={c.paragraphs} unit={unit} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const align = { top: "flex-start", middle: "center", bottom: "flex-end" }[item.anchor];
  return (
    <div
      style={{
        ...place(item.box), display: "flex", flexDirection: "column", justifyContent: align, background: item.fill ?? undefined,
        border: item.line && !item.line.startsWith("linear") ? `max(1px, ${unit * 100}cqw) solid ${item.line}` : undefined,
        borderRadius: item.round === "full" ? "50%" : item.round === "corner" ? `${12 * unit * 100}cqw` : undefined,
        padding: item.inset.map((n) => `${n * 100}cqw`).join(" "), lineHeight: 1.15, overflowWrap: "break-word",
      }}
    >
      <SlideText paragraphs={item.paragraphs} unit={unit} />
    </div>
  );
}

function SlideCanvas({ slide, deck, label }: { slide: Slide; deck: Deck; label: string }) {
  return (
    <div role="group" aria-label={label} className="relative w-full overflow-hidden font-sans"
      style={{ containerType: "inline-size", aspectRatio: String(deck.ratio), background: slide.background }}>
      {slide.backgroundImage && <Picture image={slide.backgroundImage} alt="" className="absolute inset-0 size-full object-cover" />}
      {slide.items.map((item, i) => <Item key={i} item={item} unit={deck.unit} />)}
    </div>
  );
}

function SlideShow({ deck, fill, name }: { deck: Deck; fill: boolean; name: string }) {
  const [at, setAt] = useState(0);
  const last = deck.slides.length - 1;
  const slide = deck.slides[at];
  const move = useCallback((e: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "preventDefault">) => {
    const steps: Record<string, number | undefined> = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 };
    const step = steps[e.key];
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    setAt((n) => Math.min(last, Math.max(0, n + step)));
  }, [last]);
  // On the Present page the keys (and a presenter's clicker) work without clicking the slide first. Decks in closed
  // tabs stay where they are, and typing in a code box moves nothing.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fill) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!box.current?.offsetParent || t?.closest?.("input, textarea, select, [contenteditable]")) return;
      move(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fill, move]);
  if (!slide) return <p className="text-sm text-muted-foreground">This deck has no slides to show.</p>;
  return (
    <div ref={box} className="flex flex-col gap-2" onKeyDown={fill ? undefined : move}>
      <div tabIndex={0} role="region" aria-roledescription="slide deck" aria-label={name}
        className="mx-auto w-full overflow-hidden rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        // On the Present page the whole slide fits the window, whatever its shape.
        style={fill ? { maxWidth: `max(20rem, calc((100dvh - 10rem) * ${deck.ratio}))` } : undefined}>
        <SlideCanvas key={at} slide={slide} deck={deck} label={slide.title || `Slide ${at + 1}`} />
      </div>
      <div className="flex items-center justify-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setAt(at - 1)} disabled={at === 0}><ChevronLeft /> Back</Button>
        <span className="min-w-28 text-center text-sm tabular-nums text-muted-foreground" aria-live="polite">Slide {at + 1} of {deck.slides.length}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => setAt(at + 1)} disabled={at === last}>Next <ChevronRight /></Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the view

async function load(src: string, format: OfficeFormat): Promise<Loaded> {
  const r = await fetch(src);
  if (!r.ok) throw new OfficeFileError("The file could not be loaded. Refresh the page and try again.");
  const zip = ZipFile.open(await r.arrayBuffer());
  return format === "docx" ? { zip, format, blocks: await readDocx(zip) } : { zip, format, deck: await readPptx(zip) };
}

export default function OfficeView({ src, format, title, fileName, fill = false }: { src: string; format: OfficeFormat; title: string; fileName: string | null; fill?: boolean }) {
  const [file, setFile] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    load(src, format)
      .then((f) => { if (live) setFile(f); })
      .catch((e: unknown) => { if (live) setError(e instanceof OfficeFileError ? e.message : "This file can't be shown in the page. Download it to open it on your computer."); });
    return () => { live = false; };
  }, [src, format]);

  return (
    <div className="flex flex-col gap-3">
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!file && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Opening the file…</p>}
      {file && (
        <Zip.Provider value={file.zip}>
          {file.format === "docx" ? <WordPage blocks={file.blocks} fill={fill} /> : <SlideShow deck={file.deck} fill={fill} name={title} />}
        </Zip.Provider>
      )}
      {(!fill || error) && (
        <div className="flex flex-wrap items-center gap-3">
          <a href={src} download={fileName ?? undefined} className={buttonVariants({ size: "sm", variant: "outline" })}><Download /> Download the original</a>
          {file && <span className="text-xs text-muted-foreground">A simple view. The original has the exact layout{format === "pptx" ? ", charts and animations" : ", headers and footnotes"}.</span>}
        </div>
      )}
    </div>
  );
}
