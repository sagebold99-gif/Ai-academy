/** A small XML reader for Office files. Pure, so the Word and PowerPoint readers are tested without a browser. */
export type XmlNode = { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decode(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
    if (name) return NAMED[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The document's top element. Unknown markup is skipped; document types are never read, so nothing can expand. */
export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: "", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  for (const m of source.matchAll(TOKEN)) {
    const parent = stack[stack.length - 1]!;
    const [, cdata, close, open, attrs, self, text] = m;
    if (text !== undefined) {
      if (stack.length > 1) parent.children.push(decode(text));
    } else if (cdata !== undefined) {
      parent.children.push(cdata);
    } else if (close !== undefined) {
      if (stack.length > 1) stack.pop();
    } else if (open !== undefined) {
      const node: XmlNode = { name: open, attrs: {}, children: [] };
      for (const a of (attrs ?? "").matchAll(ATTR)) node.attrs[a[1]!] = decode(a[2] ?? a[3] ?? "");
      parent.children.push(node);
      if (!self) stack.push(node);
    }
  }
  const top = root.children.find((c): c is XmlNode => typeof c !== "string");
  if (!top) throw new Error("empty XML");
  return top;
}

export function kids(node: XmlNode | null | undefined, name?: string): XmlNode[] {
  return (node?.children ?? []).filter((c): c is XmlNode => typeof c !== "string" && (!name || c.name === name));
}

/** The first element at a path of child names, for example `child(sp, "p:spPr", "a:xfrm")`. */
export function child(node: XmlNode | null | undefined, ...path: string[]): XmlNode | null {
  let at: XmlNode | null = node ?? null;
  for (const name of path) at = kids(at, name)[0] ?? null;
  return at;
}

export function attr(node: XmlNode | null | undefined, name: string): string | null {
  return node?.attrs[name] ?? null;
}

export function num(node: XmlNode | null | undefined, name: string): number | null {
  const v = node?.attrs[name];
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** All the text under a node. */
export function textOf(node: XmlNode | null | undefined): string {
  return (node?.children ?? []).map((c) => (typeof c === "string" ? c : textOf(c))).join("");
}
