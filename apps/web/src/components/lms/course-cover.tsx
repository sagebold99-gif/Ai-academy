import { Brain, Database, Network, Route } from "lucide-react";
import { courseArt } from "@/lib/lms/course-art";
import { accent } from "@/lib/lms/format";
import { cn } from "@/lib/utils";

const ICONS = { indigo: Brain, emerald: Database, violet: Route, amber: Network, rose: Brain, sky: Network } as const;

/**
 * Cover art over the course's accent colours, the same in both themes. A course with a picture of its own
 * (lib/lms/course-art.ts) shows that; any other shows the icon of its colour. Pass the slug to get the picture.
 */
export function CourseCover({ accentName, title, slug, className, size = "md", label }: {
  accentName: string; title: string; slug?: string; className?: string; size?: "sm" | "md" | "lg"; label?: string;
}) {
  const a = accent(accentName);
  const Icon = ICONS[accentName as keyof typeof ICONS] ?? Brain;
  const art = courseArt(slug);
  return (
    <div className={cn("relative isolate overflow-hidden bg-gradient-to-br text-white", a.cover, className)} aria-hidden={art ? undefined : true}>
      <div className="cover-pattern absolute inset-0 -z-10 opacity-70" />
      <div className="absolute -right-8 -top-10 size-40 rounded-full bg-white/15 blur-2xl" />
      <div className="absolute -bottom-12 -left-6 size-36 rounded-full bg-black/15 blur-2xl" />
      {art ? (
        // A small static SVG: next/image would add its script to every page and change nothing.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={art.src} alt={art.alt} width={480} height={200} decoding="async" loading={size === "lg" ? "eager" : "lazy"}
          className="absolute inset-0 size-full max-w-none object-cover object-[68%_50%]" />
      ) : (
        <Icon className={cn("absolute right-4 bottom-4 text-white/80", size === "lg" ? "size-20" : size === "md" ? "size-12" : "size-8")} strokeWidth={1.4} />
      )}
      {label && <span aria-hidden className="absolute left-4 top-4 rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-medium backdrop-blur">{label}</span>}
      {!art && <span className="sr-only">{title}</span>}
    </div>
  );
}
