export type Rendered = { subject: string; text: string; html: string };

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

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
    case "generic":
      return { subject: String(data.subject ?? "AI Academy"), text: String(data.text ?? ""), html: `<p>${esc(data.text)}</p>` };
    default:
      throw new PermanentError(`unknown template: ${template}`);
  }
}

/** Errors that retrying can't fix (bad template, invalid recipient): go straight to dead-letter. */
export class PermanentError extends Error {}
