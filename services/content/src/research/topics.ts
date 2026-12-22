/**
 * Topics learners can follow. Each maps to arXiv categories and keywords that must appear in the title or abstract.
 * Admins will edit this list in the admin console in a later stage; for now it lives here.
 */
export type Topic = { id: string; label: string; categories: string[]; keywords: string[] };

export const TOPICS: readonly Topic[] = [
  { id: "agents", label: "LLM agents", categories: ["cs.AI", "cs.CL", "cs.LG"], keywords: ["agent", "agentic", "tool use", "multi-agent"] },
  { id: "rag", label: "RAG and retrieval", categories: ["cs.CL", "cs.IR", "cs.AI"], keywords: ["retrieval-augmented", "RAG", "retrieval"] },
  { id: "safety", label: "AI safety", categories: ["cs.AI", "cs.CL", "cs.CR", "cs.LG"], keywords: ["safety", "alignment", "jailbreak", "red teaming"] },
  { id: "small-models", label: "Small and efficient models", categories: ["cs.CL", "cs.LG"], keywords: ["small language model", "quantization", "distillation", "efficient inference"] },
  { id: "fraud", label: "Fraud and risk", categories: ["cs.LG", "cs.CR", "cs.AI", "q-fin.RM"], keywords: ["fraud", "scam", "anomaly detection", "risk"] },
  { id: "multimodal", label: "Vision and multimodal", categories: ["cs.CV", "cs.CL"], keywords: ["vision-language", "multimodal", "image", "video"] },
  { id: "education", label: "AI in education", categories: ["cs.CY", "cs.AI", "cs.CL", "cs.HC"], keywords: ["education", "tutor", "student", "learning outcomes"] },
  { id: "rl", label: "Reinforcement learning", categories: ["cs.LG", "cs.AI"], keywords: ["reinforcement learning", "RLHF", "GRPO", "reward"] },
];

export const topicById = (id: string): Topic | undefined => TOPICS.find((t) => t.id === id);

/** Topic ids from a comma-separated setting; unknown ids are dropped. Empty means the first three topics. */
export function parseTopics(setting: string | undefined): Topic[] {
  const picked = (setting ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    .map(topicById).filter((t): t is Topic => Boolean(t));
  return picked.length ? picked : TOPICS.slice(0, 3);
}
