/**
 * Reads a .docx or .pptx (a zip of XML files and pictures) in the browser, with nothing installed: the browser's own
 * DecompressionStream unpacks it. The sizes are capped, so a crafted file can't fill the tab's memory.
 */
const MAX_ENTRIES = 5_000;
const MAX_ENTRY_BYTES = 60 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;

type Bytes = Uint8Array<ArrayBuffer>;
type Entry = { method: number; packed: number; offset: number };

export class OfficeFileError extends Error {}
const broken = () => new OfficeFileError("This file could not be read. Download it to open it on your computer.");

export class ZipFile {
  private spent = 0;
  private constructor(private readonly data: Bytes, private readonly entries: Map<string, Entry>) {}

  static open(buffer: ArrayBuffer): ZipFile {
    const data = new Uint8Array(buffer);
    const view = new DataView(buffer);
    // The directory's end record sits in the last 64 KB.
    let end = -1;
    for (let i = data.length - 22; i >= Math.max(0, data.length - 65_557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw broken();
    const count = view.getUint16(end + 10, true);
    if (count > MAX_ENTRIES) throw broken();
    let at = view.getUint32(end + 16, true);
    const entries = new Map<string, Entry>();
    const names = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (at + 46 > data.length || view.getUint32(at, true) !== 0x02014b50) throw broken();
      const nameLength = view.getUint16(at + 28, true);
      const name = names.decode(data.subarray(at + 46, at + 46 + nameLength)).replace(/^\/+/, "");
      entries.set(name, { method: view.getUint16(at + 10, true), packed: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return new ZipFile(data, entries);
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** The file's bytes, or null when the archive has no such file. */
  async bytes(name: string): Promise<Bytes | null> {
    const e = this.entries.get(name);
    if (!e) return null;
    const view = new DataView(this.data.buffer);
    if (e.offset + 30 > this.data.length || view.getUint32(e.offset, true) !== 0x04034b50) throw broken();
    const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
    if (start + e.packed > this.data.length) throw broken();
    const packed = this.data.slice(start, start + e.packed);
    if (e.method === 0) return this.count(packed);
    if (e.method !== 8) throw broken();
    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_ENTRY_BYTES || this.spent + size > MAX_TOTAL_BYTES) throw broken();
        parts.push(value);
      }
    } catch {
      void reader.cancel().catch(() => undefined);
      throw broken();
    }
    const out = new Uint8Array(size);
    let to = 0;
    for (const p of parts) { out.set(p, to); to += p.length; }
    return this.count(out);
  }

  async text(name: string): Promise<string | null> {
    const b = await this.bytes(name);
    return b ? new TextDecoder().decode(b) : null;
  }

  private count(b: Bytes): Bytes {
    this.spent += b.length;
    if (b.length > MAX_ENTRY_BYTES || this.spent > MAX_TOTAL_BYTES) throw broken();
    return b;
  }
}
