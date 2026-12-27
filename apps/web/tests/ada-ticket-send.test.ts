import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { handedOver } from "@academy/shared/ticket";
import { ticketLookups, ticketTurns } from "@/components/ada/use-ada-chat";
import { TicketFields } from "@/components/ticket-fields";
import type { AdaTurn } from "@/lib/ada/types";

// Ada's ticket card, the draft route and the send, with the session, the database and the hub replaced.

const CHAT: AdaTurn[] = [
  { role: "user", content: "I paid ₹4,999 for RAG Systems on 14 Dec but it won't open" },
  { role: "assistant", content: "Your order for RAG Systems still says Waiting for payment." },
  { role: "user", content: "That didn't help" },
];

describe("the form", () => {
  it("shows the needed ones with a way out, and the rest as optional", () => {
    const strict = renderToStaticMarkup(createElement(TicketFields, { kind: "payment", strict: true, details: { course: "RAG Systems" } }));
    expect(strict).toContain('value="RAG Systems"');
    expect(strict.match(/type="checkbox"/g)).toHaveLength(3);
    expect(strict.match(/\(optional\)/g)).toHaveLength(1);
    expect(renderToStaticMarkup(createElement(TicketFields, { kind: "payment" }))).not.toContain("checkbox");
  });
});

describe("what the card sends along", () => {
  it("the chat so far, without empty answers, and each look-up once", () => {
    const ms = [
      { id: "1", role: "user" as const, content: "hi" }, { id: "2", role: "assistant" as const, content: "", error: "x" },
      { id: "3", role: "assistant" as const, content: "ok", tools: ["my_orders"] }, { id: "4", role: "assistant" as const, content: "ok", tools: ["my_orders", "catalog"] },
    ];
    expect(ticketTurns(ms)).toHaveLength(3);
    expect(ticketLookups(ms)).toEqual(["my_orders", "catalog"]);
  });
});

const user = vi.fn();
vi.mock("@/lib/auth/dal", () => ({ getSessionUser: () => user() }));
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, from: () => { throw new Error("no table in this test"); } }) }));
const ask = vi.fn();
vi.mock("@/lib/ada/hub", () => ({ HubError: class extends Error {}, adaHubConfig: () => ({ baseUrl: "https://hub.example/v1", key: "hubk_x" }), askAdaJson: (...a: unknown[]) => ask(...a) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

describe("POST /api/ada/ticket and the send", async () => {
  const { POST } = await import("@/app/api/ada/ticket/route");
  const { raiseTicket } = await import("@/app/(app)/dashboard/help/actions");
  const learner = { id: "u1", roles: ["student"], profile: { full_name: "Asha Rao", is_suspended: false } };
  const post = (body: unknown) => POST(new Request("http://localhost/api/ada/ticket", { method: "POST", body: JSON.stringify(body) }));
  let over = false;
  beforeEach(() => {
    vi.clearAllMocks();
    over = false;
    user.mockResolvedValue(learner);
    rpc.mockImplementation(async (name: string) => {
      if (name === "learn_tutor_enabled") return { data: true, error: null };
      if (name === "check_rate_limit") return { data: !over, error: null };
      if (name === "my_orders") return { data: [{ id: "o1", course_title: "RAG Systems", total_paise: 499900, status: "created", expired: false, created_at: "2026-12-14T00:00:00Z", paid_at: null, invoice_number: null }], error: null };
      return { data: null, error: null };
    });
  });

  it("needs someone signed in and a question", async () => {
    expect((await post({ turns: [{ role: "assistant", content: "hi" }] })).status).toBe(400);
    user.mockResolvedValue(null);
    expect((await post({ turns: CHAT })).status).toBe(401);
    expect(ask).not.toHaveBeenCalled();
  });
  it("drafts and sends nothing", async () => {
    ask.mockResolvedValue({ kind: "payment", subject: "Course not open", summary: "I paid on 14 Dec and it is not open.", details: { paid_on: "14 Dec" } });
    expect(await (await post({ turns: CHAT, page: "/dashboard" })).json()).toMatchObject({ by: "model", kind: "payment", details: { paid_on: "14 Dec" }, courses: ["RAG Systems"] });
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("help_submit");
  });
  it("still drafts when the model fails or a limit is reached", async () => {
    ask.mockRejectedValue(new Error("down"));
    expect(await (await post({ turns: CHAT })).json()).toMatchObject({ by: "rules", kind: "payment" });
    ask.mockClear();
    over = true;
    expect(await (await post({ turns: CHAT })).json()).toMatchObject({ by: "rules" });
    expect(ask).not.toHaveBeenCalled();
  });
  it("sends one complete ticket on the person's press", async () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ from: "ada", tried: "true", kind: "payment", subject: "Course not open", body: "I paid and it is not open.", d_course: "RAG Systems", d_paid_on: "14 Dec", d_reference: "412345678901", checked: "my_orders,nonsense", page: "/dashboard", said: "" })) fd.set(k, v);
    expect(await raiseTicket({ status: "idle" }, fd)).toMatchObject({ status: "ok" });
    const sent = rpc.mock.calls.find((c) => c[0] === "help_submit")![1] as { _body: string };
    expect(sent._body).toContain("- Payment reference: 412345678901");
    expect(sent._body).toContain("Ada looked at: orders.");
    expect(handedOver(sent._body)).toBe(true);
    fd.delete("d_reference");
    rpc.mockClear();
    expect(await raiseTicket({ status: "idle" }, fd)).toMatchObject({ status: "error", fieldErrors: { d_reference: [expect.stringMatching(/don't have this/)] } });
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("help_submit");
  });
});
