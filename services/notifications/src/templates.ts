/** headers: extra mail headers (List-Unsubscribe on the newsletter), passed on by the email providers. */
export type Rendered = { subject: string; text: string; html: string; headers?: Record<string, string> };

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A /learn path from course and lesson slugs; anything that isn't a plain slug falls back to the dashboard. */
function slugPath(course: unknown, lesson?: unknown): string {
  const ok = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length <= 120;
  if (!ok(course)) return "/dashboard";
  return ok(lesson) ? `/learn/${course}/${lesson}` : `/learn/${course}`;
}

/**
 * Reminder emails end with an unsubscribe link that needs no sign-in, plus the headers behind the mail app's own
 * unsubscribe button (RFC 8058 one-click: the app POSTs to /api/email/unsubscribe). Reminders queued before migration
 * 20261229000000 carry no token and go out without it.
 */
function withUnsubscribe(mail: Rendered, token: unknown, siteUrl: string, why = "You get this reminder because you joined a course at AI Academy."): Rendered {
  if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return mail;
  const page = `${siteUrl}/email/reminders?token=${token}`;
  return {
    ...mail,
    text: `${mail.text}\n--\n${why}\nStop reminders: ${page}\n`,
    html: `${mail.html}<hr><p style="font-size:12px;color:#64748b">${esc(why)} <a href="${esc(page)}">Stop reminders</a></p>`,
    headers: {
      ...mail.headers,
      "List-Unsubscribe": `<${siteUrl}/api/email/unsubscribe?token=${token}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

/**
 * Every mail opens with the Prompt Sail logo and the brand name (docs/brand.md). Mail apps block SVG, so the logo is a
 * PNG served by the site; on a local http address there is nothing to load, so the name goes alone.
 */
function withBrandHeader(mail: Rendered, siteUrl: string): Rendered {
  const logo = siteUrl.startsWith("https://")
    ? `<img src="${esc(siteUrl)}/brand/prompt-sail-tile-96.png" width="32" height="32" alt="" style="vertical-align:middle;border:0;border-radius:7px;margin-right:8px">`
    : "";
  const header = `<p style="margin:0 0 20px">${logo}<span style="vertical-align:middle;font-weight:700;color:#14142B">Ship AI</span> <span style="vertical-align:middle;font-weight:500;color:#5B5B76">Academy</span></p>`;
  return { ...mail, html: header + mail.html };
}

export function render(template: string, data: Record<string, unknown>, siteUrl: string): Rendered {
  return withBrandHeader(renderBody(template, data, siteUrl), siteUrl);
}

function renderBody(template: string, data: Record<string, unknown>, siteUrl: string): Rendered {
  const name = typeof data.fullName === "string" && data.fullName ? data.fullName.split(" ")[0] : "there";
  switch (template) {
    case "welcome":
      return {
        subject: "Welcome to AI Academy",
        text: `Hi ${name},\n\nYour account is ready. Start here: ${siteUrl}/dashboard\n`,
        html: `<p>Hi ${esc(name)},</p><p>Your account is ready. <a href="${esc(siteUrl)}/dashboard">Open your dashboard</a>.</p>`,
      };
    case "role_granted":
      return {
        subject: `You're now ${esc(data.role)} on AI Academy`,
        text: `Hi ${name},\n\nYou have been granted the ${String(data.role)} role.\n`,
        html: `<p>Hi ${esc(name)},</p><p>You have been granted the <b>${esc(data.role)}</b> role.</p>`,
      };
    case "brand_review_ready": {
      // Branding agents (track C): daily nudge when LinkedIn or Instagram posts wait for approval.
      const n = Number.isInteger(data.count) ? Number(data.count) : 0;
      const what = n === 1 ? "1 post" : `${n} posts`;
      return {
        subject: `${what} ready for your review`,
        text: `Hi ${name},\n\n${what} for LinkedIn and Instagram are waiting for your approval. Nothing goes out until you approve it.\n${siteUrl}/admin/content/brand\n`,
        html: `<p>Hi ${esc(name)},</p><p>${esc(what)} for LinkedIn and Instagram are waiting for your approval. Nothing goes out until you approve it.</p><p><a href="${esc(siteUrl)}/admin/content/brand">Review posts</a></p>`,
      };
    }
    case "video_review_ready": {
      // News videos (track C, stage C2): daily nudge when videos wait for approval.
      const n = Number.isInteger(data.count) ? Number(data.count) : 0;
      const what = n === 1 ? "1 video" : `${n} videos`;
      return {
        subject: `${what} ready for your review`,
        text: `Hi ${name},\n\n${what} for Instagram Reels are waiting for your approval. Nothing goes out until you approve it.\n${siteUrl}/admin/content/videos\n`,
        html: `<p>Hi ${esc(name)},</p><p>${esc(what)} for Instagram Reels are waiting for your approval. Nothing goes out until you approve it.</p><p><a href="${esc(siteUrl)}/admin/content/videos">Review videos</a></p>`,
      };
    }
    case "ops_daily_digest": {
      // Agent team stage S1: one morning email listing what waits in Admin > Inbox.
      const rows = Array.isArray(data.items) ? (data.items as unknown[]) : [];
      const items = rows
        .filter((r): r is { label: unknown; count: unknown } => typeof r === "object" && r !== null)
        .map((r) => ({ label: String(r.label ?? "").slice(0, 80), count: Number.isInteger(r.count) ? Number(r.count) : 0 }))
        .filter((r) => r.label && r.count > 0)
        .slice(0, 20);
      const stopped = (Array.isArray(data.stopped) ? (data.stopped as unknown[]) : []).map((s) => String(s).slice(0, 60)).slice(0, 15);
      const total = items.reduce((n, r) => n + r.count, 0);
      const link = `${siteUrl}/admin/inbox`;
      if (items.length === 0) {
        return {
          subject: "Nothing waits for you today",
          text: `Hi ${name},\n\nYour inbox is clear: nothing to approve and no problems. The agents keep working.\n${link}\n`,
          html: `<p>Hi ${esc(name)},</p><p>Your inbox is clear: nothing to approve and no problems. The agents keep working.</p><p><a href="${esc(link)}">Open the inbox</a></p>`,
        };
      }
      const stoppedLine = stopped.length ? `Stopped after failing: ${stopped.join(", ")}. Turn them back on in Admin > Agent team once fixed.` : "";
      return {
        subject: total === 1 ? "1 thing waits for you today" : `${total} things wait for you today`,
        text: `Hi ${name},\n\nHere's what waits for you:\n${items.map((r) => `- ${r.label}: ${r.count}`).join("\n")}\n${stoppedLine ? `\n${stoppedLine}\n` : ""}\nNothing goes out until you approve it.\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>Here's what waits for you:</p><ul>${items.map((r) => `<li>${esc(r.label)}: <b>${r.count}</b></li>`).join("")}</ul>${stoppedLine ? `<p>${esc(stoppedLine)}</p>` : ""}<p>Nothing goes out until you approve it.</p><p><a href="${esc(link)}">Open the inbox</a></p>`,
      };
    }
    // Agent team stage S4 (learning team).
    case "tutor_answered": {
      const course = String(data.courseTitle ?? "your course").slice(0, 160);
      const path = slugPath(data.courseSlug, data.lessonSlug);
      const link = `${siteUrl}${path}`;
      return {
        subject: "Your question has an answer",
        text: `Hi ${name},\n\nYour question in ${course} has an answer. Read it on the lesson page:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>Your question in ${esc(course)} has an answer.</p><p><a href="${esc(link)}">Read the answer</a></p>`,
      };
    }
    case "help_answered": {
      // Agent team v2: the superadmin approved a reply to a help ticket. The answer itself stays on the site.
      const subject = String(data.subject ?? "your help request").slice(0, 120);
      const link = `${siteUrl}/dashboard/help`;
      return {
        subject: "We've answered your help request",
        text: `Hi ${name},\n\nWe've answered your help request "${subject}". Read the answer here:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>We've answered your help request &ldquo;${esc(subject)}&rdquo;.</p><p><a href="${esc(link)}">Read the answer</a></p>`,
      };
    }
    // An answer to an email from someone with no account (docs/automation/operations.md). The text is a filled reply or
    // the superadmin's own words. A reply to it reaches the support mailbox.
    case "mail_answer": {
      const body = typeof data.body === "string" ? data.body.trim() : "";
      if (!body) throw new PermanentError("mail_answer needs a body");
      const asked = String(data.subject ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 150) || "Your question";
      const link = (s: string) => esc(s).replace(/https:\/\/[^\s<>"')]+/g, (u) => {
        const end = /[.,;:]+$/.exec(u)?.[0] ?? "";
        const at = u.slice(0, u.length - end.length);
        return at === siteUrl || at.startsWith(`${siteUrl}/`) ? `<a href="${at}">${at}</a>${end}` : u;
      });
      const why = "You get this email because you wrote to AI Academy.";
      return {
        subject: /^re:/i.test(asked) ? asked : `Re: ${asked}`,
        text: `${body}\n\n--\n${why}\n`,
        html: `${body.split(/\n{2,}/).map((p) => `<p>${link(p).replace(/\n/g, "<br>")}</p>`).join("")}<hr><p style="font-size:12px;color:#64748b">${esc(why)}</p>`,
        headers: { "Reply-To": "support@shipaiacademy.com" },
      };
    }
    case "help_holding": {
      // Bug B28: the approved reply only says the team is looking into it. The ticket stays open.
      const subject = String(data.subject ?? "your help request").slice(0, 120);
      const link = `${siteUrl}/dashboard/help`;
      return {
        subject: "We're looking into your help request",
        text: `Hi ${name},\n\nWe got your help request "${subject}" and a person on our team is looking into it. We'll reply again when we have an answer. You can see it here:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>We got your help request &ldquo;${esc(subject)}&rdquo; and a person on our team is looking into it. We'll reply again when we have an answer.</p><p><a href="${esc(link)}">See your request</a></p>`,
      };
    }
    // Agent team R4, Email marketer: the newsletter's double opt-in. Only the link's owner can confirm.
    case "newsletter_confirm": {
      const token = typeof data.token === "string" && /^[0-9a-f]{64}$/.test(data.token) ? data.token : null;
      if (!token) throw new PermanentError("newsletter_confirm needs a token");
      const link = `${siteUrl}/newsletter/confirm?token=${token}`;
      return {
        subject: "Confirm your AI Academy newsletter",
        text: `Hi,\n\nSomeone (we hope you) asked for the AI Academy newsletter at this address. To start getting it on Fridays, confirm here:\n${link}\n\nIf it wasn't you, ignore this email: we won't write again.\n`,
        html: `<p>Hi,</p><p>Someone (we hope you) asked for the AI Academy newsletter at this address. To start getting it on Fridays, confirm here:</p><p><a href="${esc(link)}">Confirm my subscription</a></p><p>If it wasn't you, ignore this email: we won't write again.</p>`,
      };
    }
    // The weekly newsletter the superadmin approved: plain text, with why they get it and the unsubscribe link.
    case "newsletter": {
      const token = typeof data.unsubscribeToken === "string" && /^[0-9a-f]{64}$/.test(data.unsubscribeToken) ? data.unsubscribeToken : null;
      const body = typeof data.body === "string" ? data.body.trim().slice(0, 6000) : "";
      // Never send a newsletter that can't be unsubscribed from.
      if (!token || !body) throw new PermanentError("newsletter needs a body and an unsubscribe token");
      const subject = String(data.subject ?? "This week at AI Academy").replace(/[\r\n]+/g, " ").slice(0, 150);
      const unsubscribe = `${siteUrl}/newsletter/unsubscribe?token=${token}`;
      // An offer email (docs/automation/campaigns.md) goes only to subscribers who ticked offer emails when they signed up.
      const why = data.kind === "offer"
        ? `You get this email because you asked to hear about course offers when you signed up for the AI Academy newsletter at ${siteUrl}/newsletter and confirmed your address.`
        : `You get this email because you signed up for the AI Academy newsletter at ${siteUrl}/newsletter and confirmed your address.`;
      return {
        subject,
        text: `${body}\n\n--\n${why}\nUnsubscribe: ${unsubscribe}\n`,
        html: `${body.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}<hr><p style="font-size:12px;color:#64748b">${esc(why)} <a href="${esc(unsubscribe)}">Unsubscribe</a></p>`,
        headers: { "List-Unsubscribe": `<${unsubscribe}>` },
      };
    }
    // First-week emails (migration 20261229000000): the words come from learn.email_texts, as the superadmin saved them.
    case "first_week": {
      const token = typeof data.unsubscribeToken === "string" && /^[0-9a-f]{64}$/.test(data.unsubscribeToken) ? data.unsubscribeToken : null;
      const body = typeof data.body === "string" ? data.body.trim().slice(0, 3000) : "";
      const subject = typeof data.subject === "string" ? data.subject.replace(/[\r\n]+/g, " ").trim().slice(0, 300) : "";
      if (!token || !body || !subject) throw new PermanentError("first_week needs a subject, a body and an unsubscribe token");
      const link = `${siteUrl}${slugPath(data.courseSlug)}`;
      return withUnsubscribe({
        subject,
        text: `Hi ${name},\n\n${body}\n\nOpen the course: ${link}\n`,
        html: `<p>Hi ${esc(name)},</p>${body.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}<p><a href="${esc(link)}">Open the course</a></p>`,
      }, token, siteUrl);
    }
    // Course suggestions (migration 20270105000000): only to learners who ticked "Email me course suggestions", in the
    // words the superadmin saved in learn.suggest_settings. The link opens the public course page, tagged so a visit
    // from this email can be told apart.
    case "course_suggestion": {
      const token = typeof data.unsubscribeToken === "string" && /^[0-9a-f]{64}$/.test(data.unsubscribeToken) ? data.unsubscribeToken : null;
      const body = typeof data.body === "string" ? data.body.trim().slice(0, 3000) : "";
      const subject = typeof data.subject === "string" ? data.subject.replace(/[\r\n]+/g, " ").trim().slice(0, 300) : "";
      const slug = typeof data.courseSlug === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(data.courseSlug) && data.courseSlug.length <= 120 ? data.courseSlug : null;
      if (!token || !body || !subject || !slug) throw new PermanentError("course_suggestion needs a subject, a body, a course and an unsubscribe token");
      const link = `${siteUrl}/courses/${slug}?utm_source=email&utm_medium=email&utm_campaign=course-suggestion`;
      return withUnsubscribe({
        subject,
        text: `Hi ${name},\n\n${body}\n\nSee the course: ${link}\n`,
        html: `<p>Hi ${esc(name)},</p>${body.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}<p><a href="${esc(link)}">See the course</a></p>`,
      }, token, siteUrl, "You get this email because you asked for course suggestions from Ship AI Academy.");
    }
    case "learner_inactive": {
      const course = String(data.courseTitle ?? "your course").slice(0, 160);
      const link = `${siteUrl}${slugPath(data.courseSlug)}`;
      return withUnsubscribe({
        subject: `Pick up ${course} where you left off`,
        text: `Hi ${name},\n\nIt's been a few days since you opened ${course}. A short lesson today keeps it fresh:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>It's been a few days since you opened ${esc(course)}. A short lesson today keeps it fresh.</p><p><a href="${esc(link)}">Continue the course</a></p>`,
      }, data.unsubscribeToken, siteUrl);
    }
    case "certificate_congrats": {
      const course = String(data.courseTitle ?? "your course").slice(0, 160);
      const code = typeof data.code === "string" && /^AIA-[A-Z0-9-]{14}$/.test(data.code) ? data.code : null;
      const link = code ? `${siteUrl}/certificates/${code}` : `${siteUrl}/dashboard/certificates`;
      return {
        subject: `Congratulations on finishing ${course}`,
        text: `Hi ${name},\n\nWell done on earning your certificate for ${course}. You can view and share it here:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>Well done on earning your certificate for ${esc(course)}.</p><p><a href="${esc(link)}">View your certificate</a></p>`,
      };
    }
    case "live_session_reminder": {
      // Learner success (migration 20261226400000): a day and an hour before a live class. The join link is not in the
      // email; it opens on the course page 15 minutes before the class.
      const course = String(data.courseTitle ?? "your course").slice(0, 160);
      const session = String(data.sessionTitle ?? "Live class").replace(/[\r\n]+/g, " ").slice(0, 160);
      const when = String(data.startsAtLabel ?? "").replace(/[\r\n]+/g, " ").slice(0, 60);
      const soon = data.soon === true;
      const link = typeof data.courseSlug === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(data.courseSlug) && data.courseSlug.length <= 120
        ? `${siteUrl}/dashboard/courses/${data.courseSlug}`
        : `${siteUrl}/dashboard`;
      const lead = soon ? `Your live class starts in about an hour` : `Reminder: you have a live class coming up`;
      const at = when ? ` on ${when}` : "";
      return withUnsubscribe({
        subject: soon ? `Starting soon: ${session}` : `Live class${at}: ${session}`,
        text: `Hi ${name},\n\n${lead}: "${session}" in ${course}${at}.\n\nThe join button opens on the course page 15 minutes before the start:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>${esc(lead)}: <b>${esc(session)}</b> in ${esc(course)}${esc(at)}.</p><p>The join button opens on the course page 15 minutes before the start.</p><p><a href="${esc(link)}">Open the course</a></p>`,
      }, data.unsubscribeToken, siteUrl);
    }
    // Agent team R4 (academics): approved by the superadmin on Admin > Approvals before it is queued.
    case "instructor_checklist": {
      const course = typeof data.courseTitle === "string" && data.courseTitle ? data.courseTitle.slice(0, 160) : null;
      const items = (Array.isArray(data.items) ? (data.items as unknown[]) : []).map((i) => String(i ?? "").slice(0, 300)).filter(Boolean).slice(0, 12);
      const note = String(data.note ?? "").slice(0, 600);
      const link = `${siteUrl}/instructor`;
      const intro = course ? `Here is where "${course}" stands against the academy's course checklist:` : "Here is a short list to get your first course ready:";
      return {
        subject: course ? `Your course checklist: ${course}` : "Getting started as an AI Academy instructor",
        text: `Hi ${name},\n\n${note ? `${note}\n\n` : ""}${intro}\n${items.map((i) => `- ${i}`).join("\n")}\n\nOpen your courses: ${link}\n`,
        html: `<p>Hi ${esc(name)},</p>${note ? `<p>${esc(note)}</p>` : ""}<p>${esc(intro)}</p><ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul><p><a href="${esc(link)}">Open your courses</a></p>`,
      };
    }
    case "admissions_suggestion": {
      // No prices, and only links to the academy's own course pages.
      const courses = (Array.isArray(data.courses) ? (data.courses as unknown[]) : [])
        .filter((c): c is { title: unknown; slug: unknown } => typeof c === "object" && c !== null)
        .map((c) => ({ title: String(c.title ?? "").slice(0, 160), slug: String(c.slug ?? "") }))
        .filter((c) => c.title && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug) && c.slug.length <= 120)
        .slice(0, 2);
      if (courses.length === 0) throw new PermanentError("admissions_suggestion needs at least one course");
      const note = String(data.note ?? "").slice(0, 600);
      const why = "You're getting this one-time email because you signed up at AI Academy.";
      return {
        subject: courses.length === 1 ? `A course to start with: ${courses[0]!.title}` : "Two courses to start with at AI Academy",
        text: `Hi ${name},\n\n${note ? `${note}\n\n` : ""}${courses.map((c) => `- ${c.title}: ${siteUrl}/courses/${c.slug}`).join("\n")}\n\n${why}\n`,
        html: `<p>Hi ${esc(name)},</p>${note ? `<p>${esc(note)}</p>` : ""}<ul>${courses.map((c) => `<li><a href="${esc(`${siteUrl}/courses/${c.slug}`)}">${esc(c.title)}</a></li>`).join("")}</ul><p style="color:#666;font-size:12px">${esc(why)}</p>`,
      };
    }
    case "generic":
      return { subject: String(data.subject ?? "AI Academy"), text: String(data.text ?? ""), html: `<p>${esc(data.text)}</p>` };
    case "discussion_answered": {
      // Learner support: the instructor answered a question in a course discussion. The answer stays on the site.
      const title = String(data.title ?? "your question").slice(0, 160);
      const ada = data.by === "tutor";
      const who = ada ? "Ada, the academy's AI tutor," : "The instructor";
      const more = ada ? "\nIf it doesn't settle your question, reply there and it goes back to your instructor.\n" : "";
      const okSlug = typeof data.courseSlug === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(data.courseSlug) && data.courseSlug.length <= 120;
      const okId = typeof data.threadId === "string" && /^[0-9a-f-]{36}$/.test(data.threadId);
      const link = okSlug && okId ? `${siteUrl}/dashboard/courses/${data.courseSlug}/discussion/${data.threadId}` : `${siteUrl}/dashboard`;
      return {
        subject: "Your course question has an answer",
        text: `Hi ${name},\n\n${who} answered "${title}". Read it here:\n${link}\n${more}`,
        html: `<p>Hi ${esc(name)},</p><p>${who} answered &ldquo;${esc(title)}&rdquo;.</p><p><a href="${esc(link)}">Read the answer</a></p>${more ? `<p>${esc(more.trim())}</p>` : ""}`,
      };
    }
    case "session_request_updated": {
      // Learner support: an admin scheduled or declined a 1:1 session request. Details stay on the site.
      const labels: Record<string, string> = {
        capstone_review: "capstone review", mock_interview: "mock interview", resume_review: "resume review",
        career_chat: "career chat", doubt_session: "doubt session",
      };
      const kind = labels[String(data.kind)] ?? "1:1 session";
      const link = `${siteUrl}/dashboard/sessions`;
      const when = typeof data.scheduledAt === "string" && !Number.isNaN(Date.parse(data.scheduledAt))
        ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(data.scheduledAt)) + " IST"
        : null;
      if (data.status === "scheduled") {
        return {
          subject: `Your ${kind} is booked`,
          text: `Hi ${name},\n\nYour ${kind} is booked${when ? ` for ${when}` : ""}. The joining link and any notes are here:\n${link}\n`,
          html: `<p>Hi ${esc(name)},</p><p>Your ${esc(kind)} is booked${when ? ` for ${esc(when)}` : ""}.</p><p><a href="${esc(link)}">See the joining link and notes</a></p>`,
        };
      }
      return {
        subject: `About your ${kind} request`,
        text: `Hi ${name},\n\nWe couldn't take your ${kind} request this time. There's a note for you here:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>We couldn't take your ${esc(kind)} request this time.</p><p><a href="${esc(link)}">Read the note</a></p>`,
      };
    }
    default:
      throw new PermanentError(`unknown template: ${template}`);
  }
}

/** Errors that retrying can't fix (bad template, invalid recipient): go straight to dead-letter. */
export class PermanentError extends Error {}
