import { NEWS_SCENES, type NewsScene } from "@/lib/news-scene";
import type { NewsTopic } from "@/lib/news-topic";
import { cn } from "@/lib/utils";

/**
 * The picture at the top of a news card: the topic picks the colours, and the story's words pick the drawing
 * (lib/news-scene.ts). The drawings are ours, so nothing is copied or loaded from the story's source.
 */
const BACKGROUND: Record<NewsTopic, string> = {
  safety: "from-rose-600 to-orange-600",
  agents: "from-sky-600 to-indigo-700",
  hardware: "from-slate-700 to-slate-900",
  creative: "from-fuchsia-600 to-purple-800",
  business: "from-amber-600 to-orange-800",
  tools: "from-blue-700 to-cyan-700",
  research: "from-emerald-600 to-teal-800",
  models: "from-indigo-600 to-violet-800",
  general: "from-indigo-700 to-indigo-950",
};

export function NewsCover({ topic, scene, className }: { topic: NewsTopic; scene: NewsScene; className?: string }) {
  return (
    <div className={cn("relative aspect-[2/1] overflow-hidden bg-gradient-to-br", BACKGROUND[topic], className)}>
      {/* A small static SVG: next/image would add its script to every page and change nothing. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/news-covers/${scene}.svg`} alt={`Drawing: ${NEWS_SCENES[scene]}`} width={320} height={160} loading="lazy" decoding="async"
        className="absolute inset-0 size-full max-w-none object-cover" />
    </div>
  );
}
