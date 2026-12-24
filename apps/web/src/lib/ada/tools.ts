import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { ORDER_STATUS, statusKey } from "@/lib/lms/billing";
import { isTestCourse } from "@/lib/lms/format";
import { formatINR } from "@/lib/utils";
import { toolAllowed, type AdaToolName } from "./intents";
import type { AdaAudience } from "./types";

// Ada's tools: read-only lookups of the signed-in person's OWN data, through their own database session, so the
// database's row rules (RLS and the my_* functions, which use auth.uid()) apply as they do on the person's pages.
// No tool takes an argument from the model or the browser: there is no way to name another person, an order id or
// an email. No tool writes anything. The one write Ada can lead to, a help request, is a separate server action the
// person presses themselves (lib/ada/actions.ts).

export type AdaDb = Awaited<ReturnType<typeof createClient>>;
export type ToolContext = { db: AdaDb; userId: string; audience: AdaAudience };

const MAX_ROWS = 10;
const TOOL_TIMEOUT_MS = 4000;

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const date = (iso: string | null | undefined) => (iso ? day.format(new Date(iso)) : null);
const clip = (s: string | null | undefined, n: number) => (s ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null);

type Runner = (ctx: ToolContext) => Promise<unknown>;

const RUNNERS: Record<AdaToolName, Runner> = {
  async my_learning({ db, userId }) {
    const [enr, prog] = await Promise.all([
      db.from("enrollments").select("course_id, tier, enrolled_at, completed_at, courses(title, slug)").eq("user_id", userId)
        .order("enrolled_at", { ascending: false }).limit(MAX_ROWS),
      db.from("lesson_progress").select("course_id, completed_at").eq("user_id", userId).not("completed_at", "is", null),
    ]);
    if (enr.error) throw new Error("enrollments");
    const rows = enr.data ?? [];
    const ids = rows.map((r) => r.course_id);
    const stats = ids.length ? await db.from("course_stats").select("course_id, lesson_count").in("course_id", ids) : { data: [] };
    const lessons = new Map((stats.data ?? []).map((s) => [s.course_id, s.lesson_count]));
    const done = new Map<string, number>();
    for (const p of prog.data ?? []) done.set(p.course_id, (done.get(p.course_id) ?? 0) + 1);
    return {
      courses: rows.map((r) => {
        const c = r.courses as { title: string; slug: string } | null;
        return {
          course: c?.title ?? "A course",
          tier: r.tier === "cohort" ? "live cohort" : "self-paced",
          lessons_done: done.get(r.course_id) ?? 0,
          lessons_total: lessons.get(r.course_id) ?? null,
          enrolled_on: date(r.enrolled_at),
          finished: !!r.completed_at,
          page: c ? `/dashboard/courses/${c.slug}` : "/dashboard",
        };
      }),
    };
  },

  async my_orders({ db }) {
    const { data, error } = await db.rpc("my_orders");
    if (error) throw new Error("orders");
    return {
      orders: (data ?? []).slice(0, MAX_ROWS).map((o) => ({
        course: o.course_title,
        total: formatINR(o.total_paise),
        status: ORDER_STATUS[statusKey(o)].label,
        placed_on: date(o.created_at),
        paid_on: date(o.paid_at),
        invoice: o.invoice_number,
        page: `/dashboard/orders/${o.id}`,
      })),
    };
  },

  async my_certificates({ db }) {
    const { data, error } = await db.rpc("my_certificates");
    if (error) throw new Error("certificates");
    return {
      certificates: (data ?? []).slice(0, MAX_ROWS).map((c) => ({
        course: c.course_title,
        name_on_it: c.recipient_name,
        score_pct: c.score_pct,
        issued_on: date(c.issued_at),
        revoked: c.revoked,
        page: `/certificates/${c.code}`,
      })),
    };
  },

  async my_help_requests({ db }) {
    const { data, error } = await db.rpc("help_my_tickets");
    if (error) throw new Error("help requests");
    const label = { open: "waiting for our reply", answered: "answered", closed: "closed" } as const;
    return {
      requests: (data ?? []).slice(0, 5).map((t) => ({
        subject: t.subject,
        // An open ticket with a reply got a holding reply (bug B28): a person still follows up.
        status: t.status === "open" && t.answer ? "holding reply sent, a person will follow up" : label[t.status] ?? t.status,
        sent_on: date(t.created_at),
        answer: clip(t.answer, 400),
      })),
      page: "/dashboard/help",
    };
  },

  async my_teaching({ db, userId, audience }) {
    let q = db.from("courses").select("id, slug, title, status, price_paise, cohort_price_paise").order("updated_at", { ascending: false }).limit(MAX_ROWS);
    // Instructors see only the courses they teach. Admins may see every course, as on Admin > Courses.
    if (audience !== "admin") q = q.eq("instructor_id", userId);
    const { data, error } = await q;
    if (error) throw new Error("courses");
    const courses = data ?? [];
    const ids = courses.map((c) => c.id);
    const [stats, enr] = ids.length
      ? await Promise.all([
        db.from("course_stats").select("course_id, lesson_count").in("course_id", ids),
        db.from("enrollments").select("course_id").in("course_id", ids).limit(2000),
      ])
      : [{ data: [] }, { data: [] }];
    const lessons = new Map((stats.data ?? []).map((s) => [s.course_id, s.lesson_count]));
    const learners = new Map<string, number>();
    for (const e of enr.data ?? []) learners.set(e.course_id, (learners.get(e.course_id) ?? 0) + 1);
    return {
      courses: courses.map((c) => ({
        course: c.title,
        status: c.status,
        lessons: lessons.get(c.id) ?? 0,
        learners: learners.get(c.id) ?? 0,
        self_paced_price: `${formatINR(c.price_paise)} + GST`,
        cohort_price: c.cohort_price_paise == null ? null : `${formatINR(c.cohort_price_paise)} + GST`,
        page: `/instructor/courses/${c.id}`,
      })),
    };
  },

  async catalog({ db }) {
    const { data, error } = await db.from("courses").select("slug, title, subtitle, level, price_paise, cohort_price_paise")
      .eq("status", "published").order("published_at", { ascending: true }).limit(30);
    if (error) throw new Error("catalog");
    return {
      courses: (data ?? []).filter((c) => !isTestCourse(c)).slice(0, MAX_ROWS).map((c) => ({
        course: c.title,
        about: clip(c.subtitle, 160),
        level: c.level,
        self_paced_price: c.price_paise === 0 ? "free" : `${formatINR(c.price_paise)} + GST`,
        cohort_price: c.cohort_price_paise == null ? null : `${formatINR(c.cohort_price_paise)} + GST`,
        page: `/courses/${c.slug}`,
      })),
    };
  },
};

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export type ToolResult = { tool: AdaToolName; data: unknown } | { tool: AdaToolName; error: "not allowed" | "unavailable" };

/**
 * Runs the named tools in parallel. A tool this audience may not use is refused here as well as in toolsFor, so a
 * bug in one place can't hand a learner an instructor's tool. A failed or slow tool says "unavailable" instead of
 * failing the answer.
 */
export async function runTools(ctx: ToolContext, names: readonly AdaToolName[], timeoutMs = TOOL_TIMEOUT_MS): Promise<ToolResult[]> {
  return Promise.all(
    names.map(async (tool): Promise<ToolResult> => {
      if (!toolAllowed(tool, ctx.audience)) return { tool, error: "not allowed" };
      try {
        return { tool, data: await withTimeout(RUNNERS[tool](ctx), timeoutMs) };
      } catch {
        return { tool, error: "unavailable" };
      }
    }),
  );
}
