// Puts AI Academy's own domain in front of Cloud Run (asia-south1).
//
// Why a Worker: Cloud Run domain mapping isn't offered in Mumbai, Cloudflare's free plan can't rewrite the Host
// header (Google routes on it), and Firebase Hosting drops every cookie except `__session`, which breaks Supabase
// sign-in. This Worker forwards each request to the Cloud Run address and keeps cookies, method and body as they
// are. See docs/custom-domain.md.
//
// Settings (Worker variables, none secret):
//   ORIGIN_URL      the Cloud Run address, e.g. https://ai-academy-web-395335161231.asia-south1.run.app
//   CANONICAL_HOST  the one public host, e.g. shipaiacademy.com. Any other host routed here (www, the .in) gets a
//                   301 to it. Leave empty to serve every routed host as it is.

const HOP_BY_HOP = ["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade"];

export default {
  async fetch(request, env) {
    if (!env.ORIGIN_URL) {
      return new Response("ORIGIN_URL is not set on this Worker.", { status: 500 });
    }
    const origin = new URL(env.ORIGIN_URL);
    const incoming = new URL(request.url);
    const canonical = (env.CANONICAL_HOST || "").trim().toLowerCase();

    // One public address: www and the other domain redirect to it, path and query kept.
    if (canonical && incoming.hostname.toLowerCase() !== canonical) {
      const to = new URL(incoming.pathname + incoming.search, `https://${canonical}`);
      return Response.redirect(to.toString(), 301);
    }

    const target = new URL(incoming.pathname + incoming.search, origin);
    const headers = new Headers(request.headers);
    for (const name of HOP_BY_HOP) headers.delete(name);
    headers.delete("host");
    // Next.js compares a server action's Origin with x-forwarded-host, and the affiliate page builds links from it.
    headers.set("x-forwarded-host", incoming.host);
    headers.set("x-forwarded-proto", "https");

    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const upstream = await fetch(target.toString(), {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: "manual",
      ...(hasBody ? { duplex: "half" } : {}),
    });

    // A redirect that names the Cloud Run address is sent back on the public host instead.
    const location = upstream.headers.get("location");
    if (location) {
      const resolved = new URL(location, target);
      if (resolved.host === origin.host) {
        resolved.protocol = "https:";
        resolved.host = incoming.host;
        const out = new Response(upstream.body, upstream);
        out.headers.set("location", resolved.toString());
        return out;
      }
    }
    return upstream;
  },
};
