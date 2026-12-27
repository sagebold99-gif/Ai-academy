import { describe, expect, it } from "vitest";
import { httpFetcher } from "../src/jobs.js";

const source = (url: string) => ({ id: "s1", url, kind: "rss" }) as unknown as Parameters<ReturnType<typeof httpFetcher>>[0];

describe("httpFetcher (SSRF guard)", () => {
  it("refuses a feed address that points at the cloud metadata service", async () => {
    let called = false;
    const fetchImpl = (async () => { called = true; return new Response(""); }) as typeof fetch;
    const f = httpFetcher({ timeoutMs: 1000, maxItems: 5, fetchImpl });
    await expect(f(source("https://169.254.169.254/latest/meta-data/"))).rejects.toThrow(/private/);
    expect(called).toBe(false);
  });

  it("refuses a feed whose redirect goes to localhost", async () => {
    const fetchImpl = (async () => new Response(null, { status: 302, headers: { location: "https://localhost/admin" } })) as typeof fetch;
    const f = httpFetcher({ timeoutMs: 1000, maxItems: 5, fetchImpl, lookup: async () => ["93.184.216.34"] });
    await expect(f(source("https://feeds.example.com/rss"))).rejects.toThrow(/not allowed/);
  });

  it("still reads a normal public feed", async () => {
    const xml = `<?xml version="1.0"?><rss><channel><item><title>Hello</title><link>https://example.com/a</link></item></channel></rss>`;
    const fetchImpl = (async () => new Response(xml, { status: 200 })) as typeof fetch;
    const f = httpFetcher({ timeoutMs: 1000, maxItems: 5, fetchImpl, lookup: async () => ["93.184.216.34"] });
    const items = await f(source("https://feeds.example.com/rss"));
    expect(items.length).toBe(1);
  });
});
