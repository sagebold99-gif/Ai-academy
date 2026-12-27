import { HEX, imageFor, readPart, readRels, relByType, safeLink, type OfficeImage, type Rels } from "./package";
import { attr, child, kids, num, textOf, type XmlNode } from "./xml";
import { OfficeFileError, type ZipFile } from "./zip";

/**
 * A Word file as simple blocks the page can draw: headings, paragraphs, lists, tables, links and pictures. Deleted
 * (tracked) and hidden text and comments are left out. Headers, footers, footnotes, text boxes and exact page layout
 * are not shown.
 */
export type DocRun =
  | { kind: "text"; text: string; bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; code?: boolean; raise?: "sup" | "sub"; size?: number; color?: string; link?: string }
  | { kind: "break" }
  | { kind: "image"; image: OfficeImage; width?: number; alt: string };
export type DocParagraph = { kind: "paragraph"; heading: 0 | 1 | 2 | 3 | 4 | 5 | 6; align?: "center" | "right" | "justify"; list?: { level: number; label: string }; runs: DocRun[] };
export type DocTable = { kind: "table"; rows: { cells: { blocks: DocBlock[]; span: number }[] }[] };
export type DocBlock = DocParagraph | DocTable;

const MAX_BLOCKS = 6_000;
const EMU_PER_PX = 9_525;
const MONO = /courier|consolas|mono|menlo/i;

type RunLook = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; code?: boolean; raise?: "sup" | "sub"; size?: number; color?: string; hidden?: boolean };
type Style = { basedOn: string | null; look: RunLook; heading: number; align: string | null; num: { id: string; level: number } | null };
type Level = { format: string; text: string; start: number };
type Context = { rels: Rels; styles: Map<string, Style>; defaultStyle: string | null; levels: Map<string, Level[]>; counts: Map<string, number[]>; blocks: number };

function on(props: XmlNode | null, name: string): boolean | undefined {
  const n = child(props, name);
  if (!n) return undefined;
  return !["0", "false", "none", "off"].includes(attr(n, "w:val") ?? "1");
}

function lookOf(rPr: XmlNode | null): RunLook {
  if (!rPr) return {};
  const out: RunLook = {};
  const set = <K extends keyof RunLook>(k: K, v: RunLook[K] | undefined) => { if (v !== undefined) out[k] = v; };
  set("bold", on(rPr, "w:b"));
  set("italic", on(rPr, "w:i"));
  set("underline", on(rPr, "w:u"));
  set("strike", on(rPr, "w:strike"));
  set("hidden", on(rPr, "w:vanish"));
  const raise = attr(child(rPr, "w:vertAlign"), "w:val");
  if (raise === "superscript") out.raise = "sup";
  if (raise === "subscript") out.raise = "sub";
  const half = num(child(rPr, "w:sz"), "w:val");
  if (half) out.size = half / 2;
  const color = attr(child(rPr, "w:color"), "w:val");
  if (color && HEX.test(color)) out.color = `#${color.toLowerCase()}`;
  const font = attr(child(rPr, "w:rFonts"), "w:ascii");
  if (font) out.code = MONO.test(font);
  return out;
}

function readStyles(doc: XmlNode | null): Pick<Context, "styles" | "defaultStyle"> {
  const styles = new Map<string, Style>();
  let defaultStyle: string | null = null;
  for (const s of kids(doc, "w:style")) {
    const id = attr(s, "w:styleId");
    if (!id) continue;
    if (attr(s, "w:type") === "paragraph" && attr(s, "w:default") === "1") defaultStyle = id;
    const pPr = child(s, "w:pPr");
    const name = (attr(child(s, "w:name"), "w:val") ?? "").toLowerCase();
    const named = /^heading ([1-6])$/.exec(name);
    const outline = num(child(pPr, "w:outlineLvl"), "w:val");
    styles.set(id, {
      basedOn: attr(child(s, "w:basedOn"), "w:val"),
      look: lookOf(child(s, "w:rPr")),
      heading: name === "title" ? 1 : named ? Number(named[1]) : outline !== null && outline < 6 ? outline + 1 : 0,
      align: attr(child(pPr, "w:jc"), "w:val"),
      num: numOf(pPr),
    });
  }
  return { styles, defaultStyle };
}

function numOf(pPr: XmlNode | null): { id: string; level: number } | null {
  const n = child(pPr, "w:numPr");
  const id = attr(child(n, "w:numId"), "w:val");
  return id ? { id, level: num(child(n, "w:ilvl"), "w:val") ?? 0 } : null;
}

/** A style with everything it inherits: the nearest answer wins. */
function chain(ctx: Context, id: string | null): Style {
  const out: Style = { basedOn: null, look: {}, heading: 0, align: null, num: null };
  const seen = new Set<string>();
  for (let at = id; at && !seen.has(at); ) {
    seen.add(at);
    const s = ctx.styles.get(at);
    if (!s) break;
    out.look = { ...s.look, ...out.look };
    out.heading ||= s.heading;
    out.align ??= s.align;
    out.num ??= s.num;
    at = s.basedOn;
  }
  return out;
}

function readNumbering(doc: XmlNode | null): Map<string, Level[]> {
  const shapes = new Map<string, Level[]>();
  const levelsOf = (n: XmlNode) => {
    const out: Level[] = [];
    for (const l of kids(n, "w:lvl")) {
      out[num(l, "w:ilvl") ?? 0] = {
        format: attr(child(l, "w:numFmt"), "w:val") ?? "decimal",
        text: attr(child(l, "w:lvlText"), "w:val") ?? "",
        start: num(child(l, "w:start"), "w:val") ?? 1,
      };
    }
    return out;
  };
  for (const a of kids(doc, "w:abstractNum")) shapes.set(attr(a, "w:abstractNumId") ?? "", levelsOf(a));
  const out = new Map<string, Level[]>();
  for (const n of kids(doc, "w:num")) {
    const levels = [...(shapes.get(attr(child(n, "w:abstractNumId"), "w:val") ?? "") ?? [])];
    for (const o of kids(n, "w:lvlOverride")) {
      const i = num(o, "w:ilvl") ?? 0;
      const start = num(child(o, "w:startOverride"), "w:val");
      const base = levels[i];
      if (start !== null && base) levels[i] = { ...base, start };
    }
    out.set(attr(n, "w:numId") ?? "", levels);
  }
  return out;
}

function roman(n: number): string {
  const table: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let out = "";
  for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
  return out;
}
const letters = (n: number) => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.min(5, Math.ceil(n / 26)));

/** "3." for the third item, "2.1" for a nested one. Word and PowerPoint name the formats differently; both end here. */
export function countLabel(format: string, n: number): string {
  switch (format) {
    case "lowerLetter": return letters(n);
    case "upperLetter": return letters(n).toUpperCase();
    case "lowerRoman": return roman(n);
    case "upperRoman": return roman(n).toUpperCase();
    case "decimalZero": return String(n).padStart(2, "0");
    default: return String(n);
  }
}

function listLabel(ctx: Context, item: { id: string; level: number }): string | null {
  const levels = ctx.levels.get(item.id);
  const at = levels?.[item.level];
  if (item.id === "0" || !levels || !at || at.format === "none") return null;
  if (at.format === "bullet") return "•";
  const counts = ctx.counts.get(item.id) ?? [];
  counts[item.level] = (counts[item.level] ?? at.start - 1) + 1;
  counts.length = item.level + 1; // a new item restarts the levels under it
  ctx.counts.set(item.id, counts);
  return at.text.replace(/%([1-9])/g, (_, d: string) => {
    const i = Number(d) - 1;
    return countLabel(levels[i]?.format ?? "decimal", counts[i] ?? levels[i]?.start ?? 1);
  });
}

function pictures(ctx: Context, node: XmlNode): DocRun[] {
  const out: DocRun[] = [];
  for (const box of [...kids(node, "wp:inline"), ...kids(node, "wp:anchor")]) {
    const pic = child(box, "a:graphic", "a:graphicData", "pic:pic");
    const image = imageFor(ctx.rels, attr(child(pic, "pic:blipFill", "a:blip"), "r:embed"));
    if (!image) continue;
    const cx = num(child(box, "wp:extent"), "cx");
    out.push({ kind: "image", image, ...(cx ? { width: Math.round(cx / EMU_PER_PX) } : {}), alt: attr(child(box, "wp:docPr"), "descr") ?? "" });
  }
  return out;
}

function runsOf(ctx: Context, parent: XmlNode, base: RunLook, link?: string): DocRun[] {
  const out: DocRun[] = [];
  for (const n of kids(parent)) {
    if (n.name === "w:r") {
      const rPr = child(n, "w:rPr");
      const styled = chain(ctx, attr(child(rPr, "w:rStyle"), "w:val")).look;
      const { hidden, ...look }: RunLook = { ...base, ...styled, ...lookOf(rPr) };
      if (hidden) continue;
      const add = (text: string) => { if (text) out.push({ kind: "text", text, ...look, ...(link ? { link } : {}) }); };
      for (const c of kids(n)) {
        if (c.name === "w:t") add(textOf(c));
        else if (c.name === "w:tab") add("\t");
        else if (c.name === "w:noBreakHyphen") add("-");
        else if (c.name === "w:br" || c.name === "w:cr") { if (attr(c, "w:type") !== "page") out.push({ kind: "break" }); }
        else if (c.name === "w:drawing") out.push(...pictures(ctx, c));
        else if (c.name === "mc:AlternateContent") for (const d of kids(child(c, "mc:Choice"), "w:drawing")) out.push(...pictures(ctx, d));
      }
    } else if (n.name === "w:hyperlink") {
      out.push(...runsOf(ctx, n, base, safeLink(ctx.rels.get(attr(n, "r:id") ?? "")?.target) ?? undefined));
    } else if (n.name === "m:oMath" || n.name === "m:oMathPara") {
      const text = textOf(n);
      if (text) out.push({ kind: "text", text, italic: true });
    } else if (["w:ins", "w:smartTag", "w:sdt", "w:sdtContent", "w:fldSimple", "w:moveTo"].includes(n.name)) {
      out.push(...runsOf(ctx, n, base, link));
    }
  }
  return out;
}

const ALIGN: Record<string, DocParagraph["align"]> = { center: "center", right: "right", end: "right", both: "justify" };

function paragraph(ctx: Context, p: XmlNode): DocParagraph {
  const pPr = child(p, "w:pPr");
  const style = chain(ctx, attr(child(pPr, "w:pStyle"), "w:val") ?? ctx.defaultStyle);
  const item = numOf(pPr) ?? style.num;
  const label = item ? listLabel(ctx, item) : null;
  const align = ALIGN[attr(child(pPr, "w:jc"), "w:val") ?? style.align ?? ""];
  return {
    kind: "paragraph",
    heading: style.heading as DocParagraph["heading"],
    ...(align ? { align } : {}),
    ...(item && label !== null ? { list: { level: item.level, label } } : {}),
    runs: runsOf(ctx, p, style.look),
  };
}

function blocksOf(ctx: Context, parent: XmlNode | null): DocBlock[] {
  const out: DocBlock[] = [];
  for (const n of kids(parent)) {
    if (ctx.blocks >= MAX_BLOCKS) break;
    if (n.name === "w:p") {
      ctx.blocks++;
      out.push(paragraph(ctx, n));
    } else if (n.name === "w:tbl") {
      ctx.blocks++;
      out.push({
        kind: "table",
        rows: kids(n, "w:tr").map((tr) => ({
          cells: kids(tr, "w:tc").map((tc) => ({ blocks: blocksOf(ctx, tc), span: num(child(tc, "w:tcPr", "w:gridSpan"), "w:val") ?? 1 })),
        })),
      });
    } else if (["w:sdt", "w:sdtContent", "w:ins", "w:customXml"].includes(n.name)) {
      out.push(...blocksOf(ctx, n));
    }
  }
  return out;
}

export async function readDocx(zip: ZipFile): Promise<DocBlock[]> {
  const main = relByType(await readRels(zip, ""), "officeDocument") ?? "word/document.xml";
  const doc = await readPart(zip, main);
  const body = child(doc, "w:body");
  if (!body) throw new OfficeFileError("This isn't a Word document this page can show.");
  const rels = await readRels(zip, main);
  const part = async (type: string) => { const p = relByType(rels, type); return p ? readPart(zip, p) : null; };
  const [styles, numbering] = await Promise.all([part("styles"), part("numbering")]);
  return blocksOf({ rels, ...readStyles(styles), levels: readNumbering(numbering), counts: new Map(), blocks: 0 }, body);
}
