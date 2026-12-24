export type Rendered = { subject: string; text: string; html: string };

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A /learn path from course and lesson slugs; anything that isn't a plain slug falls back to the dashboard. */
function slugPath(course: unknown, lesson?: unknown): string {
  const ok = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length <= 120;
  if (!ok(course)) return "/dashboard";
  return ok(lesson) ? `/learn/${course}/${lesson}` : `/learn/${course}`;
}

export function render(template: string, data: Record<string, unknown>, siteUrl: string): Rendered {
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
    case "learner_inactive": {
      const course = String(data.courseTitle ?? "your course").slice(0, 160);
      const link = `${siteUrl}${slugPath(data.courseSlug)}`;
      return {
        subject: `Pick up ${course} where you left off`,
        text: `Hi ${name},\n\nIt's been a few days since you opened ${course}. A short lesson today keeps it fresh:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>It's been a few days since you opened ${esc(course)}. A short lesson today keeps it fresh.</p><p><a href="${esc(link)}">Continue the course</a></p>`,
      };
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
    case "generic":
      return { subject: String(data.subject ?? "AI Academy"), text: String(data.text ?? ""), html: `<p>${esc(data.text)}</p>` };
    case "discussion_answered": {
      // Learner support: the instructor answered a question in a course discussion. The answer stays on the site.
      const title = String(data.title ?? "your question").slice(0, 160);
      const okSlug = typeof data.courseSlug === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(data.courseSlug) && data.courseSlug.length <= 120;
      const okId = typeof data.threadId === "string" && /^[0-9a-f-]{36}$/.test(data.threadId);
      const link = okSlug && okId ? `${siteUrl}/dashboard/courses/${data.courseSlug}/discussion/${data.threadId}` : `${siteUrl}/dashboard`;
      return {
        subject: "Your course question has an answer",
        text: `Hi ${name},\n\nThe instructor answered "${title}". Read it here:\n${link}\n`,
        html: `<p>Hi ${esc(name)},</p><p>The instructor answered &ldquo;${esc(title)}&rdquo;.</p><p><a href="${esc(link)}">Read the answer</a></p>`,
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
