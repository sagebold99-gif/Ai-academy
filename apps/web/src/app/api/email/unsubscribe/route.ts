import { createClient } from "@/lib/supabase/server";
import { newsletterLinkQuery } from "@/lib/validation/newsletter";

// The mail app's own unsubscribe button (RFC 8058 one-click, List-Unsubscribe-Post on reminder emails). The app POSTs
// here without cookies, so the token in the link is the permission; it can only stop that person's reminder emails.

const tokenIn = (req: Request) =>
  newsletterLinkQuery.parse({ token: new URL(req.url).searchParams.get("token") ?? undefined }).token;

export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  const token = tokenIn(req);
  if (!token) return Response.json({ error: "bad request" }, { status: 400, headers });
  const { data, error } = await (await createClient()).rpc("learn_set_reminders", { _token: token, _on: false });
  if (error) return Response.json({ error: "try again" }, { status: 503, headers });
  return data ? Response.json({ ok: true }, { headers }) : Response.json({ error: "not found" }, { status: 404, headers });
}

/** Mail apps without one-click open the link instead. Nothing changes on GET (scanners open links): show the page. */
export function GET(req: Request) {
  const token = tokenIn(req);
  return new Response(null, {
    status: 303,
    headers: { Location: `/email/reminders${token ? `?token=${token}` : ""}`, "Cache-Control": "no-store" },
  });
}
