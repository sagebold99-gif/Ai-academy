import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * safeFetch: the one way server code fetches a URL that someone other than us chose (a news feed address an admin
 * typed, a link in a learner's message, a page the tutor is asked to read). It stops server-side request forgery:
 * the URL can't point the server at itself, the private network or a cloud metadata address.
 *
 * - https only (http only when the caller passes allowHttp), default port only, no user:password@ in the URL.
 * - The host name is resolved first and every address it gives must be public. Private, loopback, link-local,
 *   carrier-grade NAT, multicast, documentation and metadata ranges are refused, for IPv4 and IPv6 (including
 *   IPv4 hidden in IPv6, like ::ffff:127.0.0.1).
 * - Redirects are followed by hand, at most maxRedirects, and each hop is checked the same way.
 * - The whole call has a timeout (5 s by default) and the body is cut off at maxBytes (2 MB by default).
 *
 * Limit: fetch resolves the name again when it connects, so a host that changes its DNS answer between our check
 * and the connection (DNS rebinding) could still slip through. The window is milliseconds; for a hard guarantee
 * run the fetcher where the private network isn't reachable at all (GitHub Actions, Vercel functions).
 */

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

export type SafeFetchOptions = {
  /** Milliseconds for the whole call, redirects and body included. Default 5000. */
  timeoutMs?: number;
  /** Largest body kept, in bytes. Default 2 MB. A bigger body throws. */
  maxBytes?: number;
  /** Default 5. */
  maxRedirects?: number;
  /** Allow plain http too (some old RSS feeds). Default false. */
  allowHttp?: boolean;
  headers?: Record<string, string>;
  /** For tests: resolve a host name to addresses. Default: the system resolver. */
  lookup?: (host: string) => Promise<string[]>;
  /** For tests. Default: global fetch. */
  fetchImpl?: typeof fetch;
};

const DEFAULT_TIMEOUT = 5_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const BLOCKED_NAMES = /^(localhost|metadata|metadata\.google\.internal|instance-data)$|\.(localhost|internal|local|localdomain|home\.arpa)$/i;

function v4ToInt(ip: string): number {
  return ip.split(".").reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

const V4_BLOCKS: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

function privateV4(ip: string): boolean {
  const n = v4ToInt(ip);
  return V4_BLOCKS.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (n & mask) === (v4ToInt(base) & mask);
  });
}

/** The 8 groups of an IPv6 address as numbers, or null when it can't be read. */
function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  // A dotted IPv4 tail (::ffff:1.2.3.4) becomes two hex groups.
  // Split on the last colon instead of a regex, so a long input can't make matching slow.
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (lastColon >= 0 && tail.includes(".")) {
    if (isIP(tail) !== 4) return null;
    const n = v4ToInt(tail);
    s = s.slice(0, lastColon + 1) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 ? (halves[1] ? halves[1].split(":") : []) : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  const all = [...head, ...Array(fill).fill("0"), ...rest];
  if (all.length !== 8 || all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

function privateV6(ip: string): boolean {
  const g = v6Groups(ip);
  if (!g) return true; // unreadable: refuse
  const [a, b] = [g[0]!, g[1]!];
  const zeroTo = (k: number) => g.slice(0, k).every((x) => x === 0);
  if (zeroTo(8)) return true; // ::
  if (zeroTo(7) && g[7] === 1) return true; // ::1
  const embedded = () => `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  if (zeroTo(5) && g[5] === 0xffff) return privateV4(embedded()); // ::ffff:a.b.c.d
  if (zeroTo(6)) return privateV4(embedded()); // ::a.b.c.d (old compatible form)
  if (a === 0x64 && b === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return privateV4(embedded()); // NAT64
  if ((a & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((a & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((a & 0xffc0) === 0xfec0) return true; // fec0::/10 old site-local
  if ((a & 0xff00) === 0xff00) return true; // multicast
  if (a === 0x2001 && b === 0x0db8) return true; // documentation
  if (a === 0x0100 && g.slice(1, 4).every((x) => x === 0)) return true; // 100::/64 discard
  if (a === 0x2002) return privateV4(`${b >> 8}.${b & 255}.${g[2]! >> 8}.${g[2]! & 255}`); // 6to4
  return false;
}

/** True for any address the server must never call: private, loopback, link-local, metadata and the like. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return privateV4(ip);
  if (kind === 6) return privateV6(ip);
  return true;
}

const systemLookup = async (host: string) => (await dnsLookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** Checks one URL and its host's addresses. Throws UnsafeUrlError when it isn't safe to fetch. */
export async function assertSafeUrl(raw: string | URL, opts: Pick<SafeFetchOptions, "allowHttp" | "lookup"> = {}): Promise<URL> {
  let u: URL;
  try {
    u = new URL(String(raw));
  } catch {
    throw new UnsafeUrlError("not a valid URL");
  }
  if (u.protocol !== "https:" && !(opts.allowHttp && u.protocol === "http:")) throw new UnsafeUrlError("only https URLs are allowed");
  if (u.username || u.password) throw new UnsafeUrlError("URLs with a user name or password are not allowed");
  if (u.port && !((u.protocol === "https:" && u.port === "443") || (u.protocol === "http:" && u.port === "80"))) {
    throw new UnsafeUrlError("only the default port is allowed");
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || BLOCKED_NAMES.test(host)) throw new UnsafeUrlError("that host is not allowed");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new UnsafeUrlError("that address is private");
    return u;
  }
  let addresses: string[];
  try {
    addresses = await (opts.lookup ?? systemLookup)(host);
  } catch {
    throw new UnsafeUrlError("the host name did not resolve");
  }
  if (addresses.length === 0) throw new UnsafeUrlError("the host name did not resolve");
  if (addresses.some(isPrivateAddress)) throw new UnsafeUrlError("that host points to a private address");
  return u;
}

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new UnsafeUrlError("the response is too large");
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new UnsafeUrlError("the response is too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/**
 * GETs a URL chosen by someone else, safely. Returns a Response whose body is already read (at most maxBytes),
 * so .text() and .json() work as usual; response.url is the final address after redirects.
 */
export async function safeFetch(raw: string | URL, opts: SafeFetchOptions = {}): Promise<Response> {
  const doFetch = opts.fetchImpl ?? fetch;
  const maxRedirects = opts.maxRedirects ?? 5;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT);
  let url = await assertSafeUrl(raw, opts);
  for (let hop = 0; ; hop++) {
    const res = await doFetch(url, { method: "GET", headers: opts.headers, redirect: "manual", signal });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => {});
      if (hop >= maxRedirects) throw new UnsafeUrlError("too many redirects");
      url = await assertSafeUrl(new URL(location, url), opts);
      continue;
    }
    const body = await readCapped(res, opts.maxBytes ?? DEFAULT_MAX_BYTES);
    const out = new Response(res.status === 204 || res.status === 304 ? null : (body as Uint8Array<ArrayBuffer>), { status: res.status, statusText: res.statusText, headers: res.headers });
    Object.defineProperty(out, "url", { value: url.toString() });
    return out;
  }
}
