import type { MyCourse, MyOrder, OfficeFacts, PublicCourse } from "./facts.js";
import type { Ask } from "./intents.js";
import { inr } from "../platform/report.js";

/**
 * The front office's replies: fixed text filled with facts from the database. No model writes a word of them, so a reply
 * can't hold a made-up order, price or date. When the records don't settle the question, there is no reply but a reason,
 * and the superadmin gets the request with the facts.
 */
export type Rendered = { reply: string } | { person: string };
type Part = { text: string } | { person: string };

const SIGN_OFF = "The AI Academy team";
const IST = "Asia/Kolkata";
export const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: IST }).format(new Date(iso));
const clock = (iso: string) =>
  `${new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: IST }).format(new Date(iso))} at ${new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: IST }).format(new Date(iso))} IST`;

// Words that say nothing about which course is meant.
const COMMON = new Set("a an and the to of for in on with your you course courses learning system systems design production engineer engineering introduction basics complete advanced beginner beginners free live using build building".split(" "));
const tokens = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** The courses a text names: the whole title, its initials (ML, FDE), or a word only that title has. Code, not a model. */
export function coursesNamed<T extends { title: string }>(text: string, courses: readonly T[]): T[] {
  const said = tokens(text);
  const flat = ` ${said.join(" ")} `;
  const has = new Set(said);
  const titles = courses.map((c) => tokens(c.title));
  const full = courses.filter((_c, i) => flat.includes(` ${titles[i]!.join(" ")} `));
  if (full.length) return full;
  return courses.filter((_c, i) => {
    const t = titles[i]!;
    const main = t.filter((w) => !["to", "of", "and", "the", "in"].includes(w));
    // Also without the "AI" in the middle: people write FDE for Forward Deployed AI Engineer.
    const initials = [main, main.filter((w) => w !== "ai")].map((x) => x.map((w) => w[0]).join(""));
    if (initials.some((i) => i.length >= 2 && i.length <= 5 && has.has(i) && !["is", "it", "do", "as", "at", "am"].includes(i))) return true;
    return t.some((w) => w.length >= 2 && !COMMON.has(w) && has.has(w) && titles.filter((o) => o.includes(w)).length === 1);
  });
}

/** They say the money is paid. When the records don't show that, a person must look. */
export function claimsPaid(text: string): boolean {
  // "I have not paid yet" says the opposite.
  text = text.replace(/\b(not|never|haven'?t|hasn'?t|didn'?t|before i( could)?)( yet)? (been )?(paid|pay|made (the |a )?payment)\b/gi, " ");
  return /\b(i|we|i'?ve|have|has|already|just)\b.{0,25}\bpaid\b|\bpaid (for|on|via|through|using|by|yesterday|today|last)\b|\bpayment (is |was |has been |got )?(done|made|complete\w*|success\w*|went through)\b|\b(made|completed|did) (the |a |my )?payment\b|\btransaction id\b|\bbought\b|\bpurchased\b/i.test(text);
}

type Ctx = { facts: OfficeFacts; text: string; page: (path: string) => string };
const list = (lines: string[]) => lines.map((l) => `- ${l}`).join("\n");
const person = (why: string): Part => ({ person: why });
const text = (t: string): Part => ({ text: t });
const plusGst = (c: Ctx, paise: number) => (paise === 0 ? "free" : `${inr(paise).replace(/\.00$/, "")} plus ${c.facts.public.gst_rate}% GST`);

/** Their orders the text is about: those of the course it names, else all of them (newest first). Null = it names a course they never ordered. */
function ordersMeant(c: Ctx): MyOrder[] | null {
  const orders = c.facts.me?.orders ?? [];
  const named = coursesNamed(c.text, c.facts.public.courses);
  const mine = coursesNamed(c.text, orders.map((o) => ({ ...o, title: o.course })));
  if (mine.length) return mine;
  return named.length ? null : orders.slice(0, 3);
}
/** Their courses the text is about, the same way. */
function coursesMeant(c: Ctx): MyCourse[] | null {
  const mine = c.facts.me?.courses ?? [];
  const named = coursesNamed(c.text, mine);
  if (named.length) return named;
  return coursesNamed(c.text, c.facts.public.courses).length ? null : mine.slice(0, 3);
}

function orderLine(c: Ctx, o: MyOrder): string {
  const what = `Order ${o.ref} for ${o.course} (${inr(o.total_paise)} including GST)`;
  const at = c.page(`/dashboard/orders/${o.id}`);
  switch (o.status) {
    case "paid": return `${what} was paid on ${day(o.paid_at ?? o.placed_at)}, and the course is open on My learning (${c.page("/dashboard")}).`;
    case "created": return `${what} is waiting for payment. You can finish it on its page: ${at}`;
    case "expired": return `${what} was not paid in time, so it has closed. Nothing was charged for it on our side.`;
    case "cancelled": return `${what} was cancelled before it was paid.`;
    case "refunded": return `${what} was refunded on ${day(o.refunded_at ?? o.placed_at)}. The details are on its page: ${at}`;
  }
}

function orderStatus(c: Ctx): Part {
  const orders = ordersMeant(c);
  if (!orders?.length) {
    if (claimsPaid(c.text)) return person("They say they paid, and no order for it is on their account.");
    return text(`I can't find an order${orders === null ? " for that course" : ""} on this account. If you used another email address, sign in with that one and open Orders (${c.page("/dashboard/orders")}).`);
  }
  if (orders.some((o) => o.status === "paid" && !o.opened)) return person("An order is paid but its course is not open.");
  if (claimsPaid(c.text) && !orders.some((o) => o.status === "paid")) return person("They say they paid, and the order does not show it.");
  return text(orders.map((o) => orderLine(c, o)).join("\n"));
}

function invoice(c: Ctx): Part {
  const orders = ordersMeant(c);
  const paid = (orders ?? []).filter((o) => o.status === "paid");
  if (paid.some((o) => !o.invoice)) return person("A paid order has no invoice.");
  if (!paid.length) {
    if (claimsPaid(c.text)) return person("They say they paid, and no paid order is on their account.");
    return text("An invoice is made as soon as an order is paid. I can't see a paid order on this account yet.");
  }
  return text([
    ...paid.map((o) => `Your GST invoice ${o.invoice} for ${o.course} is on its order page: ${c.page(`/dashboard/orders/${o.id}`)}`),
    "Open it, then print it or save it as a PDF from your browser.",
  ].join("\n"));
}

function accessMissing(c: Ctx): Part {
  const open = coursesMeant(c);
  const orders = ordersMeant(c) ?? [];
  if (orders.some((o) => o.status === "paid" && !o.opened)) return person("An order is paid but its course is not open.");
  if (open?.length) {
    if (open.some((m) => !m.live)) return person("A course they joined is not published right now.");
    return text(`${open.map((m) => m.title).join(" and ")} ${open.length > 1 ? "are" : "is"} open on your account. Go to My learning (${c.page("/dashboard")}) and press Continue. If you don't see it there, sign out and sign in again with the email address you use on this account.`);
  }
  const waiting = orders.filter((o) => o.status === "created");
  if (waiting.length && !claimsPaid(c.text)) return text(`${orderLine(c, waiting[0]!)} The course opens as soon as the payment is confirmed, usually within a few minutes.`);
  return person("They can't open a course, and the records don't show why.");
}

function payAgain(c: Ctx): Part {
  const orders = ordersMeant(c) ?? [];
  if (claimsPaid(c.text) && !orders.some((o) => o.status === "paid")) return person("They say they paid, and the order does not show it.");
  const waiting = orders.find((o) => o.status === "created");
  if (waiting) return text(`${orderLine(c, waiting)} The price is held until the order closes.`);
  const closed = orders.find((o) => o.status === "expired" || o.status === "cancelled");
  if (closed) {
    const slug = c.facts.public.courses.find((p) => p.title === closed.course)?.slug;
    return text(`${orderLine(c, closed)} To pay now, open ${slug ? c.page(`/courses/${slug}`) : `the course page (${c.page("/courses")})`} and press Buy again: that makes a new order at today's price.`);
  }
  return howToBuy(c);
}

/** With an order already waiting, paying means finishing that one. */
function howToPay(c: Ctx): Part {
  return ordersMeant(c)?.some((o) => o.status === "created") ? payAgain(c) : howToBuy(c);
}
const howToBuy = (c: Ctx): Part =>
  text(`To buy a course, open its page from ${c.page("/courses")} and press Buy. Checkout shows the price, GST and the total before you pay. The course opens as soon as the payment is confirmed, usually within a few minutes.`);

function priceLine(c: Ctx, p: PublicCourse): string {
  const cohort = p.cohort_price_paise ? `; live cohort ${plusGst(c, p.cohort_price_paise)}` : "";
  return `${p.title}: ${plusGst(c, p.price_paise)}${cohort} (${c.page(`/courses/${p.slug}`)})`;
}
function price(c: Ctx): Part {
  const all = c.facts.public.courses;
  if (!all.length) return person("No course is published.");
  const named = coursesNamed(c.text, all);
  // Whole rupees and a whole GST rate, so the sum is exact; checkout shows the same.
  const total = (paise: number) => (paise > 0 && paise % 100 === 0 && Number.isInteger(c.facts.public.gst_rate) ? inr(paise + (paise * c.facts.public.gst_rate) / 100) : null);
  const sums = named.flatMap((p) => (total(p.price_paise) ? [`${p.title} with GST: ${total(p.price_paise)} in all (GST ${inr((p.price_paise * c.facts.public.gst_rate) / 100)}).`] : []));
  if (named.length) return text(`${[list(named.map((p) => priceLine(c, p))), ...sums].join("\n")}\nCheckout shows the exact total before you pay.`);
  return text(`These are all our courses and prices today:\n${list(all.slice(0, 15).map((p) => priceLine(c, p)))}`);
}

const levelLine = (c: Ctx, p: PublicCourse) =>
  `${p.title}: ${p.level ? `${p.level} level, ` : ""}${p.lessons} lessons (${c.page(`/courses/${p.slug}`)})`;
function courseList(c: Ctx): Part {
  const all = c.facts.public.courses;
  if (!all.length) return person("No course is published.");
  return text(`These are all our courses today:\n${list(all.slice(0, 15).map((p) => levelLine(c, p)))}`);
}
function courseInfo(c: Ctx): Part {
  const named = coursesNamed(c.text, c.facts.public.courses);
  if (!named.length) return courseList(c);
  return text(`${list(named.map((p) => levelLine(c, p)))}\nThe course page lists every module and lesson, and what you need to know first.`);
}
function freeCourse(c: Ctx): Part {
  const free = c.facts.public.courses.filter((p) => p.price_paise === 0);
  if (!free.length) return text(`There is no free course right now. Paid courses have free preview lessons on their pages when the instructor adds them: ${c.page("/courses")}`);
  return text(`Yes. ${free.length > 1 ? "These courses are" : "This course is"} free:\n${list(free.map((p) => levelLine(c, p)))}\nOpen it and press Enroll.`);
}
function cohort(c: Ctx): Part {
  const all = c.facts.public.courses;
  const named = coursesNamed(c.text, all);
  const from = named.length ? named : all;
  const live = from.filter((p) => p.cohort_price_paise);
  if (!live.length) return text(`${named.length ? `${named.map((p) => p.title).join(" and ")} has` : "We have"} no live cohort open right now. The self-paced course has every lesson, lab, quiz and exam: ${c.page("/courses")}`);
  return text(list(live.map((p) =>
    `${p.title}: live cohort ${plusGst(c, p.cohort_price_paise!)}, ${p.cohort_starts_on ? `starts on ${day(`${p.cohort_starts_on}T06:00:00Z`)}` : "start date not set yet"} (${c.page(`/courses/${p.slug}`)})`)));
}

const signIn = (c: Ctx): Part =>
  text(`Sign in or sign up at ${c.page("/login")} with your email address. We email you a sign-in code, so there is nothing to remember. If it doesn't come within a few minutes, look in your spam folder, then ask for a new one on the same page.`);

function howToStart(c: Ctx): Part {
  const mine = coursesMeant(c) ?? [];
  const next = mine.find((m) => m.live && m.next_lesson);
  if (next) return text(`Your courses are on My learning (${c.page("/dashboard")}). To go on with ${next.title}, open its next lesson, "${next.next_lesson!.title}": ${c.page(`/learn/${next.slug}/${next.next_lesson!.slug}`)}`);
  return text(`Pick a course at ${c.page("/courses")}. A free course starts with one press of Enroll; a paid one opens after checkout. Your courses then show on My learning (${c.page("/dashboard")}), with a Continue button.`);
}

function progress(c: Ctx): Part {
  const mine = coursesMeant(c);
  if (mine === null) return text(`That course isn't on this account yet. You can open it from ${c.page("/courses")}.`);
  if (!mine.length) return text(`You haven't joined a course on this account yet. Pick one at ${c.page("/courses")}.`);
  return text(list(mine.map((m) => {
    const at = `${m.title}: ${m.done ?? 0} of ${m.total ?? 0} lessons done`;
    if (m.next_lesson) return `${at}. Next: "${m.next_lesson.title}" (${c.page(`/learn/${m.slug}/${m.next_lesson.slug}`)})`;
    return `${at}. Your score is on the course page: ${c.page(`/dashboard/courses/${m.slug}`)}`;
  })));
}

function certificate(c: Ctx): Part {
  const mine = coursesMeant(c);
  const held = c.facts.me?.certificates ?? [];
  if (!mine?.length) {
    const named = coursesNamed(c.text, held.map((k) => ({ ...k, title: k.course })));
    if (named.length) return named.some((k) => k.revoked) ? person("They ask about a certificate that was revoked.") : text(named.map((k) => `Your certificate for ${k.course}: ${c.page(`/certificates/${k.code}`)}`).join("\n"));
    return certificateInfo(c);
  }
  const lines: string[] = [];
  for (const m of mine) {
    const k = held.find((x) => x.course === m.title);
    if (k?.revoked) return person("They ask about a certificate that was revoked.");
    if (k) lines.push(`Your certificate for ${m.title} is ready: ${c.page(`/certificates/${k.code}`)} Open it to save it as a PDF or share it.`);
    else if (m.certificates_on === false) return person("They ask for a certificate, and certificates are off for that course.");
    else if (m.eligible) lines.push(`You have met every rule for ${m.title}. Open ${c.page(`/dashboard/courses/${m.slug}`)} and press Get my certificate.`);
    else if (m.missing?.length) lines.push(`For the ${m.title} certificate, what is left: ${m.missing.map((x) => x[0]!.toLowerCase() + x.slice(1)).join("; ")}. The score card on ${c.page(`/dashboard/courses/${m.slug}`)} shows each part.`);
    else return person("They ask for a certificate, and the records don't show what is missing.");
  }
  return text(lines.join("\n"));
}
const certificateInfo = (c: Ctx): Part =>
  text(`You get a certificate when you meet the course's rules: the lessons, exams and pass mark shown on the course's score card. A Get my certificate button then appears on the course page, and your certificates are listed at ${c.page("/dashboard/certificates")}.`);
const certificateCheck = (c: Ctx): Part =>
  text(`Anyone can check a certificate at ${c.page("/certificates")} with the code printed on it. The page shows the name, the course and the dates, and says if it was revoked.`);

function liveClass(c: Ctx): Part {
  const all = c.facts.me?.classes ?? [];
  const named = coursesNamed(c.text, all.map((x) => ({ ...x, label: x.title, title: x.course })));
  const show = named.length ? named.map((n) => ({ course: n.course, title: n.label, starts_at: n.starts_at })) : all;
  if (!show.length) return text("No live class is scheduled for your courses right now. When one is, it shows on the course page.");
  return text(`Your next live classes:\n${list(show.map((x) => `${x.title} (${x.course}): ${clock(x.starts_at)}`))}\nThe joining link is on the course page in My learning (${c.page("/dashboard")}).`);
}

const jobs = (c: Ctx): Part =>
  text(`We don't promise a job or a placement. The courses give you projects to show, and the Careers page (${c.page("/careers")}) covers your resume, your portfolio and interviews.`);

const ownRecords = (c: Ctx): Part =>
  text(`For your safety we don't discuss an account or an order by email. Sign in at ${c.page("/login")} with the email address you use with us: your orders and invoices are at ${c.page("/dashboard/orders")} and your courses at ${c.page("/dashboard")}. If something there looks wrong, send a request from ${c.page("/dashboard/help")} and we answer it from your records.`);

type Renderer = (c: Ctx) => Part;
const PUBLIC: Partial<Record<Ask, Renderer>> = {
  price, how_to_pay: howToPay, course_list: courseList, course_info: courseInfo, free_course: freeCourse, cohort, sign_in: signIn,
  certificate_check: certificateCheck, jobs, how_to_start: howToStart,
};
const OWN: Partial<Record<Ask, Renderer>> = {
  order_status: orderStatus, invoice, access_missing: accessMissing, pay_again: payAgain, progress, certificate, live_class: liveClass,
};

/** Letters only, so a name can't carry a link or an instruction into a reply. */
export const firstName = (name: string | null | undefined): string =>
  /^(\p{L}[\p{L}'-]{0,29})[.,]?$/u.exec((name ?? "").trim().split(/\s+/)[0] ?? "")?.[1] ?? "there";

/**
 * The whole reply for what they ask, in the order they asked it. `site` is set for emails, which need full addresses.
 * With no records (`facts.me` missing) only public questions are answered, and one about an account gets the safe way in.
 */
export function renderReply(asks: readonly Ask[], request: { subject: string; body: string }, facts: OfficeFacts, opts: { name?: string | null; site?: string | null } = {}): Rendered {
  const c: Ctx = { facts, text: `${request.subject}\n${request.body}`, page: (p) => `${opts.site ?? ""}${p}` };
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const ask of asks) {
    const f = PUBLIC[ask] ?? (facts.me ? OWN[ask] : ask === "certificate" ? certificateInfo : OWN[ask] ? ownRecords : undefined);
    if (!f) return { person: "No agent has the facts for this." };
    const p = f(c);
    if ("person" in p) return p;
    if (!seen.has(p.text)) parts.push(p.text);
    seen.add(p.text);
  }
  if (!parts.length) return { person: "No agent has the facts for this." };
  const reply = [`Hi ${firstName(facts.me ? facts.me.first_name : opts.name)},`, ...parts, SIGN_OFF].join("\n\n");
  return reply.length <= 2000 ? { reply } : { person: "The full answer is too long for one reply." };
}

/** The person's records in a few lines, for the superadmin's card. */
export function recordSections(facts: OfficeFacts): { label: string; text: string }[] {
  const me = facts.me;
  if (!me) return [];
  const orders = me.orders.map((o) => `- ${o.ref} · ${o.course} · ${inr(o.total_paise)} · ${o.status} · placed ${day(o.placed_at)}${o.paid_at ? ` · paid ${day(o.paid_at)}` : ""}${o.invoice ? ` · invoice ${o.invoice}` : ""} · course ${o.opened ? "open" : "not open"}`);
  const courses = me.courses.map((m) => `- ${m.title} · ${m.done ?? 0} of ${m.total ?? 0} lessons`);
  return [
    { label: "Their orders", text: orders.join("\n").slice(0, 2000) || "None on this account." },
    { label: "Their courses", text: courses.join("\n").slice(0, 2000) || "None on this account." },
  ];
}
