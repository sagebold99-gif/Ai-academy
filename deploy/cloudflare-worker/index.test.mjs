// Run with: node --test deploy/cloudflare-worker/
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker from "./src/index.js";

const env = { ORIGIN_URL: "https://web-123.asia-south1.run.app", CANONICAL_HOST: "shipaiacademy.com" };
const realFetch = globalThis.fetch;
let seen;
function stub(response) {
  globalThis.fetch = async (url, init) => {
    seen = { url, init, body: init.body ? await new Response(init.body).text() : undefined };
    return response;
  };
}
afterEach(() => { globalThis.fetch = realFetch; seen = undefined; });

test("forwards path, query, method, cookies and body to Cloud Run with the public host", async () => {
  stub(new Response("ok", { status: 200, headers: { "set-cookie": "sb-auth=1; Path=/; HttpOnly" } }));
  const res = await worker.fetch(new Request("https://shipaiacademy.com/login?next=%2Fcourses", {
    method: "POST", headers: { cookie: "a=1", origin: "https://shipaiacademy.com", "next-action": "abc" }, body: "x=1",
  }), env);
  assert.equal(seen.url, "https://web-123.asia-south1.run.app/login?next=%2Fcourses");
  assert.equal(seen.init.method, "POST");
  assert.equal(seen.init.redirect, "manual");
  assert.equal(seen.body, "x=1");
  assert.equal(seen.init.headers.get("cookie"), "a=1");
  assert.equal(seen.init.headers.get("origin"), "https://shipaiacademy.com");
  assert.equal(seen.init.headers.get("x-forwarded-host"), "shipaiacademy.com");
  assert.equal(seen.init.headers.get("x-forwarded-proto"), "https");
  assert.equal(seen.init.headers.get("host"), null);
  assert.equal(res.headers.get("set-cookie"), "sb-auth=1; Path=/; HttpOnly");
});

test("GET sends no body", async () => {
  stub(new Response("ok"));
  await worker.fetch(new Request("https://shipaiacademy.com/"), env);
  assert.equal(seen.init.body, undefined);
});

test("other hosts get a 301 to the canonical host, path and query kept", async () => {
  stub(new Response("should not be called"));
  const res = await worker.fetch(new Request("https://www.shipaiacademy.in/courses/rag?x=1"), env);
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "https://shipaiacademy.com/courses/rag?x=1");
  assert.equal(seen, undefined);
});

test("a redirect naming the Cloud Run address is rewritten to the public host", async () => {
  stub(new Response(null, { status: 307, headers: { location: "https://web-123.asia-south1.run.app/dashboard" } }));
  const res = await worker.fetch(new Request("https://shipaiacademy.com/auth/callback?code=1"), env);
  assert.equal(res.status, 307);
  assert.equal(res.headers.get("location"), "https://shipaiacademy.com/dashboard");
});

test("relative and outside redirects pass through", async () => {
  stub(new Response(null, { status: 302, headers: { location: "https://accounts.google.com/o/oauth2" } }));
  const res = await worker.fetch(new Request("https://shipaiacademy.com/login"), env);
  assert.equal(res.headers.get("location"), "https://accounts.google.com/o/oauth2");
  stub(new Response(null, { status: 302, headers: { location: "/courses" } }));
  const rel = await worker.fetch(new Request("https://shipaiacademy.com/x"), env);
  assert.equal(rel.headers.get("location"), "https://shipaiacademy.com/courses");
});

test("without CANONICAL_HOST every routed host is served", async () => {
  stub(new Response("ok"));
  const res = await worker.fetch(new Request("https://www.shipaiacademy.com/"), { ORIGIN_URL: env.ORIGIN_URL });
  assert.equal(res.status, 200);
  assert.equal(seen.init.headers.get("x-forwarded-host"), "www.shipaiacademy.com");
});

test("missing ORIGIN_URL is a clear 500", async () => {
  const res = await worker.fetch(new Request("https://shipaiacademy.com/"), {});
  assert.equal(res.status, 500);
});
