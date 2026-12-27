import { attr, kids, parseXml, type XmlNode } from "./xml";
import type { ZipFile } from "./zip";

/** What Word and PowerPoint files share: parts that point at each other, pictures and link targets. */
export type Rel = { type: string; target: string; external: boolean };
export type Rels = Map<string, Rel>;

/** "ppt/slides" + "../media/a.png" -> "ppt/media/a.png". */
export function resolvePart(from: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const at = from.split("/").slice(0, -1);
  for (const step of target.split("/")) {
    if (step === "..") at.pop();
    else if (step && step !== ".") at.push(step);
  }
  return at.join("/");
}

export async function readPart(zip: ZipFile, name: string): Promise<XmlNode | null> {
  const text = await zip.text(name);
  return text ? parseXml(text) : null;
}

export async function readRels(zip: ZipFile, part: string): Promise<Rels> {
  const slash = part.lastIndexOf("/");
  const doc = await readPart(zip, `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`);
  const out: Rels = new Map();
  for (const r of kids(doc, "Relationship")) {
    const id = attr(r, "Id");
    const target = attr(r, "Target");
    if (!id || !target) continue;
    const external = attr(r, "TargetMode") === "External";
    out.set(id, { type: (attr(r, "Type") ?? "").split("/").pop() ?? "", target: external ? target : resolvePart(part, target), external });
  }
  return out;
}

export function relByType(rels: Rels, type: string): string | null {
  for (const r of rels.values()) if (r.type === type && !r.external) return r.target;
  return null;
}

/** Only ordinary web and mail links leave a document. */
export function safeLink(url: string | null | undefined): string | null {
  return url && /^(https?:\/\/|mailto:)\S+$/i.test(url) ? url : null;
}

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
};
/** The picture's type when a browser can draw it. Windows drawings (.emf, .wmf) can't be, and .svg is left out because it can hold scripts. */
export function imageType(name: string): string | null {
  return IMAGE_TYPES[name.toLowerCase().split(".").pop() ?? ""] ?? null;
}

export type OfficeImage = { part: string; type: string };
export function imageFor(rels: Rels, id: string | null): OfficeImage | null {
  const r = id ? rels.get(id) : null;
  if (!r || r.external) return null;
  const type = imageType(r.target);
  return type ? { part: r.target, type } : null;
}

export const HEX = /^[0-9a-f]{6}$/i;
