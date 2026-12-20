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
    case "generic":
      return { subject: String(data.subject ?? "AI Academy"), text: String(data.text ?? ""), html: `<p>${esc(data.text)}</p>` };
    default:
      throw new PermanentError(`unknown template: ${template}`);
  }
}

/** Errors that retrying can't fix (bad template, invalid recipient): go straight to dead-letter. */
export class PermanentError extends Error {}
