import type { AdaAudience } from "./types";

// How Ada presents herself in the floating assistant. Same name and initial as the lesson tutor (the tutor's
// persona in packages/shared/src/personas.ts); the label always says AI, and there is no face or photo.

export const ADA = {
  name: "Ada",
  label: "Ada · AI assistant",
  initial: "A",
  smallPrint: "Ada is an AI and can make mistakes. She can't change your account or payments; a person handles help requests.",
  thinking: ["Ada is looking this up…", "Ada is writing…"],
} as const;

export function greeting(audience: AdaAudience, firstName: string | null): string {
  const hi = firstName ? `Hi ${firstName}, I'm Ada` : "Hi, I'm Ada";
  switch (audience) {
    case "visitor":
      return `${hi}, the academy's AI assistant. Ask me about courses, prices, certificates or refunds. Sign in and I can also look at your own courses and orders.`;
    case "instructor":
      return `${hi}, the academy's AI assistant. I can look at the courses you teach and learn, your orders and certificates, and explain how the course builder works.`;
    case "admin":
      return `${hi}, the academy's AI assistant. I can look at your own data and courses, and explain where things are on the site.`;
    default:
      return `${hi}, the academy's AI assistant. I can look at your courses, progress, orders, certificates and help requests, and pass anything I can't solve to the team.`;
  }
}

export const STARTERS: Record<AdaAudience, readonly string[]> = {
  visitor: ["Which course should I start with?", "How do refunds work?", "How do I check a certificate?"],
  learner: ["Where am I in my courses?", "I paid but my course didn't open", "How do I get my certificate?"],
  instructor: ["How are my courses doing?", "How do I publish a course?", "How do I set up a live cohort?"],
  admin: ["Where do approvals wait?", "How are my courses doing?", "How do refunds work?"],
};
