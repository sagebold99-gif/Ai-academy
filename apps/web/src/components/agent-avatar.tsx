import { cn } from "@/lib/utils";

/**
 * An agent's profile picture, from apps/web/public/agents (docs/automation/avatars.md). Use the picture from about 48 px
 * up, and the icon (the head only) below that. Decorative: the agent's name always
 * stands beside it, with the word AI (the characters look human, and an agent never passes for a person).
 * Give the size with a class, such as "size-16".
 */
export function AgentAvatar({ agent, icon, className }: { agent: string; icon?: boolean; className?: string }) {
  return (
    // A small static SVG: next/image would add its script to every page and change nothing.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/agents/${agent}${icon ? "-icon" : ""}.svg`} alt="" width={256} height={256} decoding="async"
      className={cn("shrink-0 rounded-full bg-muted", className)} />
  );
}
