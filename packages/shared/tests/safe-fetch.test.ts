import { describe, expect, it } from "vitest";
import { assertSafeUrl, isPrivateAddress, safeFetch, UnsafeUrlError } from "../src/safe-fetch.js";

const publicLookup = async () => ["93.184.216.34"];
const lookupMap = (m: Record<string, string[]>) => async (h: string) => {
  if (!(h in m)) throw new Error("ENOTFOUND");
  return m[h]!;
};

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1",
    "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1", "::1", "::", "fe80::1", "fd00::1", "fc00::abcd",
    "::ffff:127.0.0.1", "::ffff:169.254.169.254", "::ffff:7f00:1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "ff02::1",
    "2001:db8::1", "not-an-ip",
  ])("refuses %s", (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it("stays fast on a very long made-up address", () => {
    const start = Date.now();
    expect(isPrivateAddress(`::${"0".repeat(50_000)}1.2.3.4`)).toBe(true);
    expect(Date.now() - start).toBeLessThan(200);
  });

  it.each(["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8"])("allows %s", (ip) =>
    expect(isPrivateAddress(ip)).toBe(false));
});

describe("assertSafeUrl", () => {
  it("refuses the cloud metadata address", async () => {
    await expect(assertSafeUrl("https://169.254.169.254/latest/meta-data/")).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(assertSafeUrl("http://169.254.169.254/", { allowHttp: true })).rejects.toThrow(/private/);
    await expect(assertSafeUrl("https://metadata.google.internal/computeMetadata/v1/")).rejects.toThrow(/not allowed/);
  });

  it("refuses localhost by name, by address and by a name that resolves to it", async () => {
    await expect(assertSafeUrl("https://localhost/")).rejects.toThrow(/not allowed/);
    await expect(assertSafeUrl("https://app.localhost/")).rejects.toThrow(/not allowed/);
    await expect(assertSafeUrl("https://[::1]/")).rejects.toThrow(/private/);
    await expect(assertSafeUrl("https://evil.example/", { lookup: async () => ["127.0.0.1"] })).rejects.toThrow(/private/);
    await expect(assertSafeUrl("https://mixed.example/", { lookup: async () => ["93.184.216.34", "10.0.0.5"] })).rejects.toThrow(/private/);
  });

  it("refuses http, odd ports and credentials", async () => {
    await expect(assertSafeUrl("http://example.com/", { lookup: publicLookup })).rejects.toThrow(/https/);
    await expect(assertSafeUrl("https://example.com:8443/", { lookup: publicLookup })).rejects.toThrow(/port/);
    await expect(assertSafeUrl("https://u:p@example.com/", { lookup: publicLookup })).rejects.toThrow(/password/);
    await expect(assertSafeUrl("file:///etc/passwd")).rejects.toThrow(/https/);
    await expect(assertSafeUrl("not a url")).rejects.toThrow(/valid/);
  });

  it("allows a public https URL", async () => {
    const u = await assertSafeUrl("https://example.com/feed.xml", { lookup: publicLookup });
    expect(u.hostname).toBe("example.com");
  });
});

describe("safeFetch", () => {
  it("refuses a redirect to a private address", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (u: URL | string) => {
      calls.push(String(u));
      return new Response(null, { status: 302, headers: { location: "https://internal.example/admin" } });
    }) as typeof fetch;
    const lookup = lookupMap({ "feed.example": ["93.184.216.34"], "internal.example": ["10.0.0.7"] });
    await expect(safeFetch("https://feed.example/rss", { fetchImpl, lookup })).rejects.toThrow(/private/);
    expect(calls).toEqual(["https://feed.example/rss"]);
  });

  it("refuses a redirect to the metadata address written as an IP", async () => {
    const fetchImpl = (async () => new Response(null, { status: 301, headers: { location: "http://169.254.169.254/" } })) as typeof fetch;
    await expect(safeFetch("https://feed.example/", { fetchImpl, lookup: publicLookup, allowHttp: true })).rejects.toThrow(/private/);
  });

  it("follows safe redirects and returns the final body and url", async () => {
    const fetchImpl = (async (u: URL | string) =>
      String(u).endsWith("/old")
        ? new Response(null, { status: 301, headers: { location: "/new" } })
        : new Response("hello", { status: 200 })) as typeof fetch;
    const res = await safeFetch("https://feed.example/old", { fetchImpl, lookup: publicLookup });
    expect(await res.text()).toBe("hello");
    expect(res.url).toBe("https://feed.example/new");
  });

  it("stops after too many redirects", async () => {
    const fetchImpl = (async () => new Response(null, { status: 302, headers: { location: "/again" } })) as typeof fetch;
    await expect(safeFetch("https://feed.example/", { fetchImpl, lookup: publicLookup, maxRedirects: 2 })).rejects.toThrow(/too many/);
  });

  it("cuts off a body over the cap", async () => {
    const fetchImpl = (async () => new Response("x".repeat(5000), { status: 200 })) as typeof fetch;
    await expect(safeFetch("https://feed.example/", { fetchImpl, lookup: publicLookup, maxBytes: 1000 })).rejects.toThrow(/too large/);
  });

  it("times out", async () => {
    const fetchImpl = ((_u: unknown, init?: RequestInit) =>
      new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;
    await expect(safeFetch("https://feed.example/", { fetchImpl, lookup: publicLookup, timeoutMs: 50 })).rejects.toThrow();
  });
});
