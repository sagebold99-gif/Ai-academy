// Client-safe types shared by the Ada support widget (components/ada) and its API route (app/api/ada).
// Nothing here imports server code, so the widget's chunk stays small.
import type { TicketDetails, TicketKind } from "@academy/shared/ticket";

/** Who Ada is talking to. Decides which tools she may use and how many messages a day she answers. */
export type AdaAudience = "visitor" | "learner" | "instructor" | "admin";

export type AdaTurn = { role: "user" | "assistant"; content: string };

/** A help article Ada used, shown under her answer as a link on this site. */
export type AdaSource = { id: string; title: string; href: string };

/**
 * Ada couldn't settle it: the panel asks whether to raise a ticket (docs/ticket-handover.md). Subject and body are the
 * person's own words, used when no summary can be written. `tried` is true when Ada answered first, so the ticket goes
 * to a person instead of the help desk's agents.
 */
export type AdaHandoff = { subject: string; body: string; tried?: boolean };

/** What POST /api/ada/ticket answers: a ticket for the person to check, change and send. Nothing is sent by it. */
export type AdaTicketDraft = {
  kind: TicketKind;
  subject: string;
  summary: string;
  details: TicketDetails;
  /** The person's last message, sent along word for word when the summary is a model's. */
  said: string | null;
  /** Their own courses, offered while they type a course. */
  courses: string[];
  by: "model" | "rules";
};

/** How someone likes to learn; also the kinds of web resources Ada finds (docs/automation/desk-tools.md). */
export const LEARN_KINDS = ["read", "watch", "try"] as const;
export type LearnKind = (typeof LEARN_KINDS)[number];

/** Offered under an answer about a lesson: checked web resources of these kinds. */
export type AdaLearn = { lessonId: string; kinds: LearnKind[] };

/** What GET /api/ada answers when the panel opens. */
export type AdaStatus = {
  audience: AdaAudience;
  firstName: string | null;
  /** False: Ada answers from the help articles only (signed out, the owner's switch off, or no hub settings). */
  llm: boolean;
};

/** One line of the newline-delimited JSON stream POST /api/ada sends back. */
export type AdaEvent =
  | { type: "tools"; used: string[] }
  | { type: "sources"; sources: AdaSource[] }
  | { type: "delta"; text: string }
  | { type: "handoff"; handoff: AdaHandoff }
  | { type: "learn"; learn: AdaLearn }
  | { type: "done" }
  | { type: "error"; message: string; handoff?: AdaHandoff };

/** Limits on what the browser may send, checked again on the server. */
export const ADA_MAX_INPUT = 1000;
export const ADA_MAX_TURNS = 12;
