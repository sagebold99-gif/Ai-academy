import { countLabel } from "./docx";
import { HEX, imageFor, readPart, readRels, relByType, safeLink, type OfficeImage, type Rels } from "./package";
import { attr, child, kids, num, textOf, type XmlNode } from "./xml";
import { OfficeFileError, type ZipFile } from "./zip";

/**
 * A PowerPoint file as slides the page can draw: text, pictures, plain shapes and tables where the deck put them, with
 * the deck's own colours. Speaker notes are never read, because learners see this view. Hidden slides are left out.
 * Charts, SmartArt, video and animations are not drawn; their place is marked.
 */
export type SlideRun = { text: string; bold?: boolean; italic?: boolean; underline?: boolean; size: number; color: string; link?: string };
export type SlideParagraph = { align: "left" | "center" | "right" | "justify"; level: number; bullet: string | null; runs: SlideRun[] };
/** Position and size as fractions of the slide, so the page can scale it to any width. */
export type Box = { x: number; y: number; w: number; h: number; turn: number };
export type SlideItem =
  | { kind: "shape"; box: Box; fill: string | null; line: string | null; round: "none" | "corner" | "full"; anchor: "top" | "middle" | "bottom"; inset: [number, number, number, number]; paragraphs: SlideParagraph[] }
  | { kind: "image"; box: Box; image: OfficeImage; alt: string }
  | { kind: "table"; box: Box; columns: number[]; rows: { cells: { fill: string | null; span: number; paragraphs: SlideParagraph[] }[] }[] }
  | { kind: "missing"; box: Box; what: string };
export type Slide = { background: string; backgroundImage: OfficeImage | null; items: SlideItem[]; title: string };
/** `unit`: one point as a fraction of the slide's width. */
export type Deck = { ratio: number; unit: number; slides: Slide[] };

const MAX_SLIDES = 400;
const EMU_PER_POINT = 12_700;

type Theme = Map<string, string>;
type Sheet = { doc: XmlNode; rels: Rels; tree: XmlNode | null };
type Look = { size?: number; bold?: boolean; italic?: boolean; underline?: boolean; color?: string };
type Matrix = { sx: number; sy: number; dx: number; dy: number };
type Context = { width: number; height: number; theme: Theme; layout: Sheet | null; master: Sheet | null; defaults: XmlNode | null };

// ---------------------------------------------------------------- colours

const NAMED: Record<string, string> = { white: "ffffff", black: "000000", red: "ff0000", green: "008000", blue: "0000ff", yellow: "ffff00", gray: "808080", orange: "ffa500" };

function toHsl(hex: string): [number, number, number] {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function fromHsl(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return f(0) + f(8) + f(4);
}

/** The colour inside a fill, line or text property, as CSS; null when there is none. */
function colorOf(holder: XmlNode | null, theme: Theme): string | null {
  for (const c of kids(holder)) {
    let hex: string | null = null;
    const val = attr(c, "val") ?? "";
    if (c.name === "a:srgbClr") hex = val;
    else if (c.name === "a:schemeClr") hex = theme.get(val) ?? null;
    else if (c.name === "a:sysClr") hex = attr(c, "lastClr") ?? (val === "window" ? "ffffff" : "000000");
    else if (c.name === "a:prstClr") hex = NAMED[val] ?? null;
    if (!hex || !HEX.test(hex)) continue;
    const [h, saturation, lightness] = toHsl(hex);
    let s = saturation;
    let l = lightness;
    let alpha = 1;
    for (const m of kids(c)) {
      const v = (num(m, "val") ?? 100_000) / 100_000;
      if (m.name === "a:lumMod") l *= v;
      else if (m.name === "a:lumOff") l += v;
      else if (m.name === "a:satMod") s = Math.min(1, s * v);
      else if (m.name === "a:shade") l *= v;
      else if (m.name === "a:tint") l = l * v + (1 - v);
      else if (m.name === "a:alpha") alpha = v;
    }
    l = Math.min(1, Math.max(0, l));
    const out = `#${fromHsl(h, s, l)}`;
    return alpha < 1 ? out + Math.round(alpha * 255).toString(16).padStart(2, "0") : out;
  }
  return null;
}

/** A shape's own fill as CSS: a colour or a two-colour gradient. undefined when the shape doesn't say. */
function fillOf(props: XmlNode | null, theme: Theme): string | null | undefined {
  if (child(props, "a:noFill")) return null;
  const solid = child(props, "a:solidFill");
  if (solid) return colorOf(solid, theme);
  const grad = child(props, "a:gradFill");
  if (grad) {
    const stops = kids(child(grad, "a:gsLst"), "a:gs").map((g) => ({ at: (num(g, "pos") ?? 0) / 1000, color: colorOf(g, theme) })).filter((g) => g.color).sort((a, b) => a.at - b.at);
    if (stops.length < 2) return stops[0]?.color ?? null;
    const angle = (num(child(grad, "a:lin"), "ang") ?? 5_400_000) / 60_000 + 90;
    return `linear-gradient(${Math.round(angle)}deg, ${stops.map((g) => `${g.color} ${Math.round(g.at)}%`).join(", ")})`;
  }
  return undefined;
}

function readTheme(doc: XmlNode | null, map: XmlNode | null): Theme {
  const raw = new Map<string, string>();
  for (const c of kids(child(doc, "a:themeElements", "a:clrScheme"))) {
    const v = kids(c)[0];
    const hex = attr(v, "lastClr") ?? attr(v, "val");
    if (hex && HEX.test(hex)) raw.set(c.name.replace("a:", ""), hex);
  }
  const theme: Theme = new Map(raw);
  const names: Record<string, string> = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2", ...(map?.attrs ?? {}) };
  for (const [from, to] of Object.entries(names)) {
    const hex = raw.get(to);
    if (hex) theme.set(from, hex);
  }
  return theme;
}

// ---------------------------------------------------------------- placeholders: a slide's boxes take what they don't say from the layout, then the master

type Place = { type: string; idx: string | null };
function placeOf(sp: XmlNode): Place | null {
  for (const nv of kids(sp)) {
    if (!nv.name.startsWith("p:nv")) continue;
    const ph = child(nv, "p:nvPr", "p:ph");
    if (ph) return { type: attr(ph, "type") ?? "body", idx: attr(ph, "idx") };
  }
  return null;
}
const FAMILY: Record<string, string> = { ctrTitle: "title", subTitle: "body", obj: "body" };
const family = (t: string) => FAMILY[t] ?? t;

function parents(ctx: Context, place: Place | null): XmlNode[] {
  if (!place) return [];
  const find = (sheet: Sheet | null, byIdx: boolean) => {
    const boxes = kids(sheet?.tree, "p:sp").flatMap((sp) => { const p = placeOf(sp); return p ? [{ sp, p }] : []; });
    return (byIdx && place.idx !== null ? boxes.find((b) => b.p.idx === place.idx) : undefined)
      ?? boxes.find((b) => b.p.type === place.type) ?? boxes.find((b) => family(b.p.type) === family(place.type));
  };
  return [find(ctx.layout, true)?.sp, find(ctx.master, false)?.sp].filter((x): x is XmlNode => !!x);
}

// ---------------------------------------------------------------- text

function lookOf(rPr: XmlNode | null, theme: Theme): Look {
  const out: Look = {};
  const size = num(rPr, "sz");
  if (size) out.size = size / 100;
  const flag = (n: string) => { const v = attr(rPr, n); return v === null ? undefined : v === "1" || v === "true"; };
  const [b, i] = [flag("b"), flag("i")];
  if (b !== undefined) out.bold = b;
  if (i !== undefined) out.italic = i;
  const u = attr(rPr, "u");
  if (u !== null) out.underline = u !== "none";
  const fill = child(rPr, "a:solidFill");
  const color = fill ? colorOf(fill, theme) : null;
  if (color) out.color = color;
  return out;
}

type TextSource = { styles: (XmlNode | null)[]; color?: string };
const ALIGN: Record<string, SlideParagraph["align"]> = { ctr: "center", r: "right", just: "justify", l: "left" };

function paragraphs(ctx: Context, body: XmlNode | null, rels: Rels, source: TextSource, scale: number): SlideParagraph[] {
  const { theme } = ctx;
  const counts: number[] = [];
  return kids(body, "a:p").map((p) => {
    const pPr = child(p, "a:pPr");
    const level = Math.min(8, num(pPr, "lvl") ?? 0);
    // Nearest first: the paragraph, the box's own list style, then the layout, master and deck defaults.
    const levels = [pPr, ...[child(body, "a:lstStyle"), ...source.styles].map((s) => child(s, `a:lvl${level + 1}pPr`))];
    const look = levels.slice(1).reduceRight<Look>((acc, l) => ({ ...acc, ...lookOf(child(l, "a:defRPr"), theme) }), {});
    if (source.color && !levels.slice(1, 2).some((l) => child(l, "a:defRPr", "a:solidFill"))) look.color = source.color;
    const size = (s: number | undefined) => Math.round((s ?? 18) * scale * 10) / 10;
    const runs: SlideRun[] = [];
    for (const r of kids(p)) {
      if (r.name === "a:br") { runs.push({ text: "\n", size: size(look.size), color: look.color ?? "" }); continue; }
      if (r.name !== "a:r" && r.name !== "a:fld") continue;
      const rPr = child(r, "a:rPr");
      const own = { ...look, ...lookOf(rPr, theme) };
      const link = safeLink(rels.get(attr(child(rPr, "a:hlinkClick"), "r:id") ?? "")?.target);
      const text = textOf(child(r, "a:t"));
      if (!text) continue;
      runs.push({
        text, size: size(own.size), color: own.color ?? `#${theme.get("tx1") ?? "000000"}`,
        ...(own.bold ? { bold: true } : {}), ...(own.italic ? { italic: true } : {}), ...(own.underline ? { underline: true } : {}), ...(link ? { link } : {}),
      });
    }
    let bullet: string | null = null;
    for (const l of levels) {
      if (child(l, "a:buNone")) break;
      const auto = child(l, "a:buAutoNum");
      const char = attr(child(l, "a:buChar"), "char");
      if (auto) {
        counts[level] = (counts[level] ?? (num(auto, "startAt") ?? 1) - 1) + 1;
        const t = attr(auto, "type") ?? "arabicPeriod";
        const format = t.startsWith("alphaLc") ? "lowerLetter" : t.startsWith("alphaUc") ? "upperLetter" : t.startsWith("romanLc") ? "lowerRoman" : t.startsWith("romanUc") ? "upperRoman" : "decimal";
        bullet = `${countLabel(format, counts[level]!)}${t.endsWith("Period") ? "." : t.includes("Paren") ? ")" : ""}`;
        break;
      }
      // Bullets from symbol fonts (Wingdings and the like) are other letters in an ordinary font, so draw a dot.
      if (char) { bullet = /^[\u2010-\u25ff\u2013-]$/.test(char) ? char : "•"; break; }
    }
    counts.length = level + (bullet && counts[level] ? 1 : 0);
    const align = levels.map((l) => attr(l, "algn")).find((a) => a);
    return { align: ALIGN[align ?? "l"] ?? "left", level, bullet: runs.length ? bullet : null, runs };
  });
}

// ---------------------------------------------------------------- shapes

const UNIT: Matrix = { sx: 1, sy: 1, dx: 0, dy: 0 };

function boxOf(ctx: Context, xfrm: XmlNode | null, m: Matrix): Box | null {
  const off = child(xfrm, "a:off");
  const ext = child(xfrm, "a:ext");
  const [x, y, w, h] = [num(off, "x"), num(off, "y"), num(ext, "cx"), num(ext, "cy")];
  if (x === null || y === null || w === null || h === null) return null;
  return {
    x: (x * m.sx + m.dx) / ctx.width, y: (y * m.sy + m.dy) / ctx.height,
    w: (w * m.sx) / ctx.width, h: (h * m.sy) / ctx.height, turn: (num(xfrm, "rot") ?? 0) / 60_000,
  };
}

const ANCHOR = { t: "top", ctr: "middle", b: "bottom" } as const;

function shape(ctx: Context, sp: XmlNode, rels: Rels, m: Matrix): SlideItem | null {
  const place = placeOf(sp);
  const chain = [sp, ...parents(ctx, place)];
  const first = <T,>(pick: (n: XmlNode) => T | null | undefined): T | null => { for (const n of chain) { const v = pick(n); if (v !== null && v !== undefined) return v; } return null; };
  let own = true;
  const box = first((n) => { const b = boxOf(ctx, child(n, "p:spPr", "a:xfrm"), own ? m : UNIT); own = false; return b; });
  if (!box) return null;
  const { theme } = ctx;
  const style = child(sp, "p:style");
  let fill: string | null | undefined;
  for (const n of chain) { fill = fillOf(child(n, "p:spPr"), theme); if (fill !== undefined) break; }
  if (fill === undefined) fill = style && attr(child(style, "a:fillRef"), "idx") !== "0" ? colorOf(child(style, "a:fillRef"), theme) : null;
  const ln = child(sp, "p:spPr", "a:ln");
  let line = ln ? fillOf(ln, theme) : undefined;
  if (line === undefined) line = style && attr(child(style, "a:lnRef"), "idx") !== "0" ? colorOf(child(style, "a:lnRef"), theme) : null;
  const geometry = first((n) => attr(child(n, "p:spPr", "a:prstGeom"), "prst"));
  const bodies = chain.map((n) => child(n, "p:txBody"));
  const bodyPr = (name: string) => { for (const b of bodies) { const v = attr(child(b, "a:bodyPr"), name); if (v !== null) return v; } return null; };
  const inset = (["tIns", "rIns", "bIns", "lIns"] as const).map((n, i) => Number(bodyPr(n) ?? (i % 2 ? 91_440 : 45_720)) / ctx.width) as [number, number, number, number];
  const kind = place ? (family(place.type) === "title" ? "p:titleStyle" : family(place.type) === "body" ? "p:bodyStyle" : "p:otherStyle") : null;
  const fontColor = style ? colorOf(child(style, "a:fontRef"), theme) : null;
  const text = paragraphs(ctx, bodies[0] ?? null, rels, {
    styles: [...bodies.slice(1).map((b) => child(b, "a:lstStyle")), kind ? child(ctx.master?.doc, "p:txStyles", kind) : null, ctx.defaults],
    ...(fontColor ? { color: fontColor } : {}),
  }, (num(child(bodies[0], "a:bodyPr", "a:normAutofit"), "fontScale") ?? 100_000) / 100_000);
  if (!fill && !line && !text.some((p) => p.runs.length)) return null;
  return {
    kind: "shape", box, fill: fill ?? null, line: line ?? null,
    round: geometry === "ellipse" ? "full" : geometry?.startsWith("round") ? "corner" : "none",
    anchor: ANCHOR[(bodyPr("anchor") ?? "t") as keyof typeof ANCHOR] ?? "top", inset, paragraphs: text,
  };
}

/**
 * PowerPoint's default table look ("Medium Style 2"), one id per theme color. A file names the style without spelling it
 * out, so only these are drawn: a guess at another style could put white text on a light row.
 */
const TABLE_STYLES = new Map([
  ["{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}", "dk1"], ["{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}", "accent1"],
  ["{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}", "accent2"], ["{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}", "accent3"],
  ["{00A15C55-8517-42AA-B614-E9B94910E393}", "accent4"], ["{7DF18680-E054-41AD-8BC1-D1AEF772440D}", "accent5"],
  ["{93296810-A885-4BE3-A3E7-6D5BEEA58F35}", "accent6"],
]);

/** `share` of a color, the rest white. */
function tint(hex: string, share: number): string {
  return `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * share).toString(16).padStart(2, "0")).join("")}`;
}

function table(ctx: Context, frame: XmlNode, tbl: XmlNode, rels: Rels, box: Box): SlideItem {
  const widths = kids(child(tbl, "a:tblGrid"), "a:gridCol").map((c) => num(c, "w") ?? 1);
  const total = widths.reduce((a, b) => a + b, 0) || 1;
  const headed = attr(child(tbl, "a:tblPr"), "firstRow") === "1";
  const banded = attr(child(tbl, "a:tblPr"), "bandRow") === "1";
  const style = TABLE_STYLES.get(textOf(child(tbl, "a:tblPr", "a:tableStyleId")).trim().toUpperCase());
  const accent = `#${ctx.theme.get(style ?? "accent1") ?? "4472c4"}`;
  const lookOfRow = (r: number): { fill: string | null; color?: string } => {
    if (headed && r === 0) return { fill: accent, color: "#ffffff" };
    if (!style) return { fill: null };
    return { fill: tint(accent, banded && (r - (headed ? 1 : 0)) % 2 === 0 ? 0.25 : 0.12), color: `#${ctx.theme.get("dk1") ?? "000000"}` };
  };
  return {
    kind: "table", box, columns: widths.map((w) => w / total),
    rows: kids(tbl, "a:tr").map((tr, r) => ({
      cells: kids(tr, "a:tc").filter((tc) => attr(tc, "hMerge") !== "1" && attr(tc, "vMerge") !== "1").map((tc) => {
        const fill = fillOf(child(tc, "a:tcPr"), ctx.theme);
        const look = lookOfRow(r);
        const color = style || fill === undefined ? look.color : undefined;
        return {
          fill: fill === undefined ? look.fill : fill, span: num(tc, "gridSpan") ?? 1,
          paragraphs: paragraphs(ctx, child(tc, "a:txBody"), rels, { styles: [ctx.defaults], ...(color ? { color } : {}) }, 1),
        };
      }),
    })),
  };
}

function walk(ctx: Context, tree: XmlNode | null, rels: Rels, own: boolean, m: Matrix = UNIT): SlideItem[] {
  const out: SlideItem[] = [];
  for (const n of kids(tree)) {
    if (attr(child(n, "p:nvSpPr", "p:cNvPr") ?? child(n, "p:nvPicPr", "p:cNvPr") ?? child(n, "p:nvGrpSpPr", "p:cNvPr"), "hidden") === "1") continue;
    // A layout's or master's placeholders are only patterns ("Click to add title"); its other shapes are part of the look.
    if (!own && placeOf(n)) continue;
    if (n.name === "p:sp" || n.name === "p:cxnSp") {
      const s = shape(ctx, n, rels, m);
      if (s) out.push(s);
    } else if (n.name === "p:pic") {
      const box = boxOf(ctx, child(n, "p:spPr", "a:xfrm"), m) ?? parents(ctx, placeOf(n)).map((p) => boxOf(ctx, child(p, "p:spPr", "a:xfrm"), UNIT)).find((b) => b) ?? null;
      if (!box) continue;
      const image = imageFor(rels, attr(child(n, "p:blipFill", "a:blip"), "r:embed"));
      const alt = attr(child(n, "p:nvPicPr", "p:cNvPr"), "descr") ?? "";
      out.push(image ? { kind: "image", box, image, alt } : { kind: "missing", box, what: "Picture" });
    } else if (n.name === "p:grpSp") {
      const x = child(n, "p:grpSpPr", "a:xfrm");
      const at = { x: num(child(x, "a:off"), "x") ?? 0, y: num(child(x, "a:off"), "y") ?? 0, w: num(child(x, "a:ext"), "cx") ?? 1, h: num(child(x, "a:ext"), "cy") ?? 1 };
      const from = { x: num(child(x, "a:chOff"), "x") ?? at.x, y: num(child(x, "a:chOff"), "y") ?? at.y, w: num(child(x, "a:chExt"), "cx") || at.w || 1, h: num(child(x, "a:chExt"), "cy") || at.h || 1 };
      const [sx, sy] = [at.w / from.w, at.h / from.h];
      out.push(...walk(ctx, n, rels, own, { sx: m.sx * sx, sy: m.sy * sy, dx: m.dx + m.sx * (at.x - from.x * sx), dy: m.dy + m.sy * (at.y - from.y * sy) }));
    } else if (n.name === "p:graphicFrame") {
      const box = boxOf(ctx, child(n, "p:xfrm"), m);
      const data = child(n, "a:graphic", "a:graphicData");
      if (!box || !data) continue;
      const tbl = child(data, "a:tbl");
      const uri = attr(data, "uri") ?? "";
      out.push(tbl ? table(ctx, n, tbl, rels, box) : { kind: "missing", box, what: uri.includes("chart") ? "Chart" : uri.includes("diagram") ? "SmartArt" : "Object" });
    } else if (n.name === "mc:AlternateContent") {
      out.push(...walk(ctx, child(n, "mc:Fallback") ?? child(n, "mc:Choice"), rels, own, m));
    }
  }
  return out;
}

function backgroundOf(sheets: (Sheet | null)[], theme: Theme): Pick<Slide, "background" | "backgroundImage"> {
  const plain = `#${theme.get("bg1") ?? "ffffff"}`;
  for (const s of sheets) {
    const bg = child(s?.doc, "p:cSld", "p:bg");
    if (!s || !bg) continue;
    const props = child(bg, "p:bgPr");
    return {
      background: (props ? fillOf(props, theme) : colorOf(child(bg, "p:bgRef"), theme)) ?? plain,
      backgroundImage: imageFor(s.rels, attr(child(props, "a:blipFill", "a:blip"), "r:embed")),
    };
  }
  return { background: plain, backgroundImage: null };
}

export async function readPptx(zip: ZipFile): Promise<Deck> {
  const main = relByType(await readRels(zip, ""), "officeDocument") ?? "ppt/presentation.xml";
  const deck = await readPart(zip, main);
  const ids = kids(child(deck, "p:sldIdLst"), "p:sldId");
  if (!deck || attr(deck, "xmlns:p") === null) throw new OfficeFileError("This isn't a PowerPoint file this page can show.");
  const width = num(child(deck, "p:sldSz"), "cx") || 12_192_000;
  const height = num(child(deck, "p:sldSz"), "cy") || 6_858_000;
  const rels = await readRels(zip, main);
  const cache = new Map<string, Promise<Sheet | null>>();
  const sheet = (part: string | null): Promise<Sheet | null> => {
    if (!part) return Promise.resolve(null);
    let s = cache.get(part);
    if (!s) {
      s = (async () => {
        const doc = await readPart(zip, part);
        return doc ? { doc, rels: await readRels(zip, part), tree: child(doc, "p:cSld", "p:spTree") } : null;
      })();
      cache.set(part, s);
    }
    return s;
  };
  const themes = new Map<string, Promise<XmlNode | null>>();
  const slides: Slide[] = [];
  for (const id of ids.slice(0, MAX_SLIDES)) {
    const slide = await sheet(rels.get(attr(id, "r:id") ?? "")?.target ?? null);
    if (!slide || attr(slide.doc, "show") === "0") continue;
    const layout = await sheet(relByType(slide.rels, "slideLayout"));
    const master = await sheet(layout ? relByType(layout.rels, "slideMaster") : null);
    const themePart = master ? relByType(master.rels, "theme") : null;
    if (themePart && !themes.has(themePart)) themes.set(themePart, readPart(zip, themePart));
    const theme = readTheme(themePart ? await themes.get(themePart)! : null, child(master?.doc, "p:clrMap"));
    const ctx: Context = { width, height, theme, layout, master, defaults: child(deck, "p:defaultTextStyle") };
    const items = [
      ...(attr(slide.doc, "showMasterSp") !== "0" && layout && attr(layout.doc, "showMasterSp") !== "0" && master ? walk(ctx, master.tree, master.rels, false) : []),
      ...(attr(slide.doc, "showMasterSp") !== "0" && layout ? walk(ctx, layout.tree, layout.rels, false) : []),
      ...walk(ctx, slide.tree, slide.rels, true),
    ];
    const titled = kids(slide.tree, "p:sp").find((sp) => { const p = placeOf(sp); return p && family(p.type) === "title"; });
    slides.push({ ...backgroundOf([slide, layout, master], theme), items, title: textOf(child(titled, "p:txBody")).replace(/\s+/g, " ").trim().slice(0, 120) });
  }
  return { ratio: width / height, unit: EMU_PER_POINT / width, slides };
}
