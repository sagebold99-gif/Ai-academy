import type { AdaToolName } from "./intents";

/** Ada's look-ups in words, for a ticket: what was already checked (docs/ticket-handover.md). */
export const ADA_LOOKED_AT: Record<AdaToolName, string> = {
  my_learning: "courses and progress",
  my_orders: "orders",
  my_certificates: "certificates",
  my_help_requests: "earlier help requests",
  my_teaching: "courses they teach",
  catalog: "the course list",
};
