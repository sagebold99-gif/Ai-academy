import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readDocx, type DocParagraph } from "@/lib/office/docx";
import { imageType, resolvePart, safeLink } from "@/lib/office/package";
import { readPptx } from "@/lib/office/pptx";
import { child, parseXml, textOf } from "@/lib/office/xml";
import { OfficeFileError, ZipFile } from "@/lib/office/zip";

/** A small zip, packed the way Word and PowerPoint do it. `lie` overwrites the packed size, like a damaged file. */
function zip(files: Record<string, string>, { pack = true, lie = 0 } = {}): ArrayBuffer {
  const local: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = pack ? deflateRawSync(raw) : raw;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(pack ? 8 : 0, 10);
    entry.writeUInt32LE(lie || data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    local.push(head, Buffer.from(name), data);
    directory.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  const all = Buffer.concat([...local, dir, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer;
}

const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (...list: [id: string, type: string, target: string, external?: boolean][]) =>
  `<Relationships>${list.map(([id, type, target, ext]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${ext ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;

describe("the file reader", () => {
  it("reads packed and plain entries", async () => {
    for (const pack of [true, false]) {
      const z = ZipFile.open(zip({ "a/b.txt": "नमस्ते", "c.txt": "x" }, { pack }));
      expect(await z.text("a/b.txt")).toBe("नमस्ते");
      expect(await z.bytes("missing")).toBeNull();
    }
  });
  it("refuses other files and damaged ones with words a person can act on", async () => {
    expect(() => ZipFile.open(new TextEncoder().encode("not an office file, only text").buffer as ArrayBuffer)).toThrow(OfficeFileError);
    await expect(ZipFile.open(zip({ "a.txt": "hello" }, { lie: 9_999 })).text("a.txt")).rejects.toThrow("Download it");
  });
  it("reads XML without expanding anything a file defines", () => {
    const doc = parseXml('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY big "boom">]><a x="1 &gt; 0"><!-- c --><b>T &amp; C &#8377;<![CDATA[<i>]]></b><c/>&big;</a>');
    expect(doc.attrs.x).toBe("1 > 0");
    expect(textOf(child(doc, "b"))).toBe("T & C ₹<i>");
    expect(textOf(doc)).not.toContain("boom");
  });
  it("finds parts, and lets only ordinary links and pictures out", () => {
    expect(resolvePart("ppt/slides/slide1.xml", "../media/a.png")).toBe("ppt/media/a.png");
    expect(resolvePart("ppt/slides/slide1.xml", "/ppt/media/a.png")).toBe("ppt/media/a.png");
    expect(safeLink("https://example.com/a")).toBe("https://example.com/a");
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("file:///etc/passwd")).toBeNull();
    expect(imageType("image1.PNG")).toBe("image/png");
    expect(imageType("drawing.svg")).toBeNull();
    expect(imageType("old.emf")).toBeNull();
  });
});

describe("Word files", () => {
  const word = (body: string) => zip({
    "_rels/.rels": rels(["r1", "officeDocument", "word/document.xml"]),
    "word/document.xml": `<w:document><w:body>${body}</w:body></w:document>`,
    "word/_rels/document.xml.rels": rels(["s", "styles", "styles.xml"], ["n", "numbering", "numbering.xml"], ["p", "image", "media/p.png"],
      ["ok", "hyperlink", "https://example.com/?a=1&amp;b=2", true], ["bad", "hyperlink", "javascript:alert(1)", true]),
    "word/styles.xml": `<w:styles>
      <w:style w:type="paragraph" w:styleId="H"><w:name w:val="heading 2"/><w:rPr><w:b/><w:color w:val="365F91"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="H-own"><w:basedOn w:val="H"/><w:rPr><w:sz w:val="40"/></w:rPr></w:style></w:styles>`,
    "word/numbering.xml": `<w:numbering><w:abstractNum w:abstractNumId="0">
      <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
      <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1.%2)"/></w:lvl></w:abstractNum>
      <w:num w:numId="7"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
  });
  const read = async (body: string) => readDocx(ZipFile.open(word(body)));
  const item = (level: number, text: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="7"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;

  it("keeps headings, with what their style inherits", async () => {
    const [p] = await read('<w:p><w:pPr><w:pStyle w:val="H-own"/><w:jc w:val="center"/></w:pPr><w:r><w:t>Week 1</w:t></w:r></w:p>');
    expect(p).toEqual({ kind: "paragraph", heading: 2, align: "center", runs: [{ kind: "text", text: "Week 1", bold: true, color: "#365f91", size: 20 }] });
  });
  it("numbers lists the way Word does", async () => {
    const labels = (await read(item(0, "a") + item(1, "b") + item(1, "c") + item(0, "d") + item(1, "e"))).map((b) => (b as DocParagraph).list?.label);
    expect(labels).toEqual(["1.", "1.a)", "1.b)", "2.", "2.a)"]);
  });
  it("leaves out deleted and hidden text, and links that aren't web links", async () => {
    const [p] = await read(`<w:p><w:del><w:r><w:delText>old price</w:delText></w:r></w:del><w:ins><w:r><w:t>new</w:t></w:r></w:ins>
      <w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r>
      <w:hyperlink r:id="ok"><w:r><w:t>site</w:t></w:r></w:hyperlink><w:hyperlink r:id="bad"><w:r><w:t>trap</w:t></w:r></w:hyperlink></w:p>`);
    expect((p as DocParagraph).runs).toEqual([
      { kind: "text", text: "new" }, { kind: "text", text: "site", link: "https://example.com/?a=1&b=2" }, { kind: "text", text: "trap" },
    ]);
  });
  it("reads tables and pictures", async () => {
    const [table, picture] = await read(`<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      <w:p><w:r><w:drawing><wp:inline><wp:extent cx="952500" cy="952500"/><wp:docPr descr="A map"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="p"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
    expect(table).toMatchObject({ kind: "table", rows: [{ cells: [{ span: 2, blocks: [{ runs: [{ text: "Cell" }] }] }] }] });
    expect((picture as DocParagraph).runs).toEqual([{ kind: "image", image: { part: "word/media/p.png", type: "image/png" }, width: 100, alt: "A map" }]);
  });
  it("says so when the file isn't a Word document", async () => {
    await expect(readDocx(ZipFile.open(zip({ "a.txt": "x" })))).rejects.toThrow(OfficeFileError);
  });
});

describe("PowerPoint files", () => {
  const box = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
  const slide = (tree: string, attrs = "") => `<p:sld ${attrs}><p:cSld><p:spTree>${tree}</p:spTree></p:cSld></p:sld>`;
  const title = (text: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const parts = {
    "_rels/.rels": rels(["r1", "officeDocument", "ppt/presentation.xml"]),
    "ppt/presentation.xml": '<p:presentation xmlns:p="x"><p:sldIdLst><p:sldId r:id="a"/><p:sldId r:id="hidden"/><p:sldId r:id="b"/></p:sldIdLst><p:sldSz cx="1000" cy="500"/></p:presentation>',
    "ppt/_rels/presentation.xml.rels": rels(["a", "slide", "slides/slide1.xml"], ["hidden", "slide", "slides/slide2.xml"], ["b", "slide", "slides/slide3.xml"]),
    "ppt/slides/slide1.xml": slide(title("Agenda")),
    "ppt/slides/_rels/slide1.xml.rels": rels(["l", "slideLayout", "../slideLayouts/l.xml"], ["n", "notesSlide", "../notesSlides/n.xml"]),
    "ppt/notesSlides/n.xml": "<p:notes>SECRET pacing</p:notes>",
    "ppt/slides/slide2.xml": slide(title("Not ready"), 'show="0"'),
    "ppt/slides/slide3.xml": slide(`<p:grpSp><p:grpSpPr><a:xfrm><a:off x="100" y="100"/><a:ext cx="200" cy="200"/><a:chOff x="0" y="0"/><a:chExt cx="100" cy="100"/></a:xfrm></p:grpSpPr>
        <p:sp><p:spPr>${box(50, 50, 50, 50)}<a:prstGeom prst="ellipse"/><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></p:spPr></p:sp></p:grpSp>
      <p:graphicFrame><p:xfrm><a:off x="0" y="0"/><a:ext cx="500" cy="250"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></p:graphicFrame>`),
    "ppt/slides/_rels/slide3.xml.rels": rels(["l", "slideLayout", "../slideLayouts/l.xml"]),
    "ppt/slideLayouts/l.xml": `<p:sldLayout><p:cSld><p:spTree>${title("Click to add title").replace("<p:spPr/>", `<p:spPr>${box(100, 50, 800, 100)}</p:spPr>`)}</p:spTree></p:cSld></p:sldLayout>`,
    "ppt/slideLayouts/_rels/l.xml.rels": rels(["m", "slideMaster", "../slideMasters/m.xml"]),
    "ppt/slideMasters/m.xml": `<p:sldMaster><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></p:bgPr></p:bg><p:spTree/></p:cSld>
      <p:clrMap bg1="dk1" tx1="lt1"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr></p:titleStyle></p:txStyles></p:sldMaster>`,
    "ppt/slideMasters/_rels/m.xml.rels": rels(["t", "theme", "../theme/t.xml"]),
    "ppt/theme/t.xml": '<a:theme><a:themeElements><a:clrScheme><a:dk1><a:srgbClr val="112233"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="FF0000"/></a:accent1></a:clrScheme></a:themeElements></a:theme>',
  };
  const deck = zip(parts);

  it("puts a title where the layout has it, in the deck's own colours", async () => {
    const { ratio, slides } = await readPptx(ZipFile.open(deck));
    expect(ratio).toBe(2);
    expect(slides[0]).toMatchObject({
      title: "Agenda", background: "#112233",
      items: [{ kind: "shape", box: { x: 0.1, y: 0.1, w: 0.8, h: 0.2, turn: 0 }, paragraphs: [{ align: "center", runs: [{ text: "Agenda", size: 44, bold: true, color: "#ffffff" }] }] }],
    });
  });
  it("never shows speaker notes, hidden slides or the layout's prompts", async () => {
    const { slides } = await readPptx(ZipFile.open(deck));
    expect(slides).toHaveLength(2);
    expect(JSON.stringify(slides)).not.toMatch(/SECRET|Not ready|Click to add/);
  });
  it("places grouped shapes and marks what it can't draw", async () => {
    const { slides } = await readPptx(ZipFile.open(deck));
    expect(slides[1]!.items).toEqual([
      { kind: "shape", box: { x: 0.2, y: 0.4, w: 0.1, h: 0.2, turn: 0 }, fill: "#800000", line: null, round: "full", anchor: "top", inset: expect.any(Array), paragraphs: [] },
      { kind: "missing", box: { x: 0, y: 0, w: 0.5, h: 0.5, turn: 0 }, what: "Chart" },
    ]);
  });
  it("keeps table text readable on a dark slide, the way the table's style does", async () => {
    const cell = (t: string, props = "") => `<a:tc><a:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></a:txBody><a:tcPr>${props}</a:tcPr></a:tc>`;
    const tableSlide = (style: string) => slide(`<p:graphicFrame><p:xfrm><a:off x="0" y="0"/><a:ext cx="500" cy="250"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
      <a:tbl><a:tblPr firstRow="1" bandRow="1">${style}</a:tblPr><a:tblGrid><a:gridCol w="1"/></a:tblGrid>
      <a:tr>${cell("Head")}</a:tr><a:tr>${cell("One")}</a:tr><a:tr>${cell("Two")}</a:tr><a:tr>${cell("Own", '<a:solidFill><a:srgbClr val="00FF00"/></a:solidFill>')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`);
    const looks = async (style: string) => {
      const { slides } = await readPptx(ZipFile.open(zip({ ...parts, "ppt/slides/slide1.xml": tableSlide(style) })));
      const item = slides[0]!.items[0]!;
      return item.kind === "table" ? item.rows.map((r) => [r.cells[0]!.fill, r.cells[0]!.paragraphs[0]!.runs[0]!.color]) : [];
    };
    expect(await looks("<a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId>")).toEqual([
      ["#FF0000", "#ffffff"], ["#ffbfbf", "#112233"], ["#ffe0e0", "#112233"], ["#00ff00", "#112233"],
    ]);
    // Any other style isn't guessed at: see-through rows, with the text in the slide's own colour.
    for (const other of ["", "<a:tableStyleId>{2D5ABB26-0587-4C30-8999-92F81FD0307C}</a:tableStyleId>"]) expect((await looks(other))[1]).toEqual([null, "#ffffff"]);
  });
});
