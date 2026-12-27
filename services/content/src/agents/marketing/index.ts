import { llmForRoute } from "../../llm.js";
import type { AgentSpec } from "../r4.js";
import { campaignManagerHandler } from "./campaign-manager.js";
import { communityHandler } from "./community.js";
import { designerHandler } from "./designer.js";
import { emailMarketerHandler } from "./email-marketer.js";

/**
 * Agents of this group, in hand-off order (docs/automation/r4-agents.md). The Designer needs no model (an image host
 * is optional: without one only the checks run). The Community manager needs the hub-fast route and YouTube or
 * Instagram; the Email marketer needs the hub-json route. Without them their tasks wait in the queue. The Campaign
 * manager uses hub-json for an offer email's opening when it is set and a plain template when it isn't, so a campaign
 * never waits on a model (docs/automation/campaigns.md).
 */
export const marketingAgents: AgentSpec[] = [
  { agent: "designer", job: "design-card", make: (d) => designerHandler(d.images) },
  {
    agent: "community",
    job: "community",
    make: (d) => {
      const llm = llmForRoute(d.llm, "hub-fast", "community");
      if (!llm) return "no model route (hub-fast) is set";
      if (!d.youtube && !d.instagram) return "neither YouTube (YT_*) nor Instagram (IG_*) is connected";
      return communityHandler({ llm, youtube: d.youtube, instagram: d.instagram, fetchImpl: d.fetchImpl });
    },
  },
  {
    agent: "email-marketer",
    job: "email-draft",
    make: (d) => {
      const llm = llmForRoute(d.llm, "hub-json", "email-draft");
      return llm ? emailMarketerHandler(llm) : "no model route (hub-json) is set";
    },
  },
  {
    agent: "campaign-manager",
    job: "campaign-plan",
    make: (d) => campaignManagerHandler(llmForRoute(d.llm, "hub-json", "campaign-plan"), d.log),
  },
];
