import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encodeQr, penalty, qrSvgPath } from "@/lib/qr";

// Expected matrices come from the Python "qrcode" package (level M, every mask forced), stored as SHA-256 of the
// rows written as 0/1 text joined by newlines. Covers version 1, 4 and 10 (16-bit length, version info blocks).
const TEXTS = [
  "https://shipaiacademy.com/certificates/AIA-7KQM-4XHD-9P2R",
  "hi",
  "https://ai-academy-prod.vercel.app/certificates/AIA-ABCD-EFGH-JK23?x=" + "y".repeat(120),
];
const CASES = [
  { text: TEXTS[0], size: 33, sha256: [
    "a6362755d2dc1342ea8eca398596f7c9a9900bffb72b9d8e38ac65a4e73bfe9b",
    "5140076734aadb84b79718a5c270ababa0eeb8a771d5f4d45f067740ead594fa",
    "c4b27fca441c709f57aee3fe10259fcc460bf64005020b263909bd588b2dd8d9",
    "5f6eeb7a73390e59b14f56903d9afa820b6b0fffaf1e34bca8040b37c251053a",
    "36535557e490b5941ec972585caafca2b97f8595f2774f0e5f5601a6d9d4adf5",
    "49c2336f52a1c36f7e55789e24bc375adde6aa323980af6ce8d9a67b1fb7a3e7",
    "0016fe28950e185458ff579915f170e5c5572e2d4ee2112628de7ae742156885",
    "2c9106c0d27035c9b0bb9b8bd9614087f4f4400bd03301b80bfd208e762188c4",
  ] },
  { text: TEXTS[1], size: 21, sha256: [
    "043e4c6b95be73010f0355a174ee67fb19b6c12b3996de0af1b42a405b437733",
    "275aae7bf9dbc910184e7751b216998633ea286f2d882241404b9bd036477d37",
    "81240590f3a630b03aa70a8aaf521ec30c4911af3307da27eeb2126afcb5b39a",
    "38bf539942cd0442d9f03b87193a15b05afb7b00bca71d8da124578557bfd04b",
    "f63a5e37bcf261355f4bed4ea9afe959c078567cc8b7e29fd3b0f7e8113fd99d",
    "add69b2b9199b2dabe94f129dcb57cde64b34d8b8414589e6d58c2f18998d942",
    "4946133694c71c9e60c7a874d47de433bbf22e4b853cca35181b3cc47968bfc8",
    "80a9f3b98d70bedc58f278de892068eaf221d8ae1c4548e8bd4cfd65739da6fd",
  ] },
  { text: TEXTS[2], size: 57, sha256: [
    "ceaa4d9c9fce5a74e35ba40d1fd0f37bfb41832b1394f6a5db74c9f5aeb82370",
    "941e9bed76c01b817b2f43440e566946b760ccc1061cb4899d89e991c9b80872",
    "ddf976bb83be635a0cda19ceb84d49659b6810aa00c6b2fd43c0b52ae4f90383",
    "6dd857c405d925391512c775f0562f4fddb74248ed6f25ba3a0498959951bdee",
    "be670ba4aa11456998f556cc9c5130afece4478c071efcf16cbc633aef50e2b7",
    "0a4f790d8ba4268776ceeebe8ab05d140f740859e6c3a4681a1b25d91375fabd",
    "0712932f9bc47faf5856cf1b482678f149031a2e7da47ab4015f3f442bdd0068",
    "1b542a83ffa7708005c8320075059a8b54dc9cdfcf0942f97edf0cf438b6f937",
  ] },
];

const digest = (m: boolean[][]) => createHash("sha256").update(m.map((r) => r.map((v) => (v ? "1" : "0")).join("")).join("\n")).digest("hex");

describe("encodeQr", () => {
  it("matches a known-good encoder for every mask", () => {
    for (const c of CASES) {
      c.sha256.forEach((sha, mask) => {
        const m = encodeQr(c.text, { mask });
        expect(m.length).toBe(c.size);
        expect(digest(m)).toBe(sha);
      });
    }
  });

  it("picks the mask with the lowest penalty", () => {
    const auto = encodeQr(TEXTS[0]);
    const best = Math.min(...Array.from({ length: 8 }, (_, mask) => penalty(encodeQr(TEXTS[0], { mask }))));
    expect(penalty(auto)).toBe(best);
  });

  it("refuses text too long for version 10", () => {
    expect(() => encodeQr("x".repeat(214))).toThrow();
    expect(encodeQr("x".repeat(213)).length).toBe(57);
  });
});

describe("qrSvgPath", () => {
  it("draws one rectangle per dark run", () => {
    expect(qrSvgPath([[true, true, false, true]])).toBe("M0 0h2v1h-2zM3 0h1v1h-1z");
    expect(qrSvgPath([[false]])).toBe("");
  });
});
