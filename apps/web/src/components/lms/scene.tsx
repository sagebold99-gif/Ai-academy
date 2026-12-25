"use client";
import { useRef, useState, type ReactNode } from "react";
import { Clapperboard, Play, SkipForward } from "lucide-react";
import { Choices, Shell, type Choice } from "@/components/lms/lesson-blocks";
import { Button } from "@/components/ui/button";

/**
 * A one-minute scene. It plays up to the question, stops there, and the learner picks a reply before seeing a strong
 * one. The captions are part of the picture; the transcript under the video carries the same words as text.
 */
export function Scene({ title, transcript, question, options, src, ask, reply }: {
  title: string; transcript: ReactNode; question: string; options: Choice[]; src: string; ask: number; reply: number;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [asked, setAsked] = useState(false);
  const stopped = useRef(false); // stop for the question once only, so a second viewing isn't interrupted

  const onTime = () => {
    const v = video.current;
    if (!v || stopped.current || v.currentTime < ask || v.currentTime >= reply) return;
    stopped.current = true;
    v.pause();
    setAsked(true);
  };
  const skip = () => {
    const v = video.current;
    stopped.current = true;
    if (v) { v.pause(); v.currentTime = ask; }
    setAsked(true);
  };
  const playReply = () => {
    const v = video.current;
    if (!v) return;
    v.currentTime = reply;
    v.scrollIntoView({ block: "nearest" });
    void v.play().catch(() => { /* the browser wants a tap on the video's own button */ });
  };

  return (
    <Shell icon={<Clapperboard />} label="One-minute scene" title={title}>
      <video ref={video} src={src} poster={src.replace(/\.mp4$/, ".jpg")} controls playsInline preload="none" onTimeUpdate={onTime}
        aria-label={`Scene: ${title}`} className="aspect-video w-full rounded-xl bg-black" />
      {transcript && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Read the transcript</summary>
          <div className="mt-2">{transcript}</div>
        </details>
      )}
      {asked ? (
        <Choices question={question} options={options}>
          <Button type="button" className="mt-4" onClick={playReply}><Play /> Watch a strong reply</Button>
        </Choices>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground">The scene stops for your answer.</p>
          <Button type="button" variant="ghost" size="sm" onClick={skip}><SkipForward /> Go to the question</Button>
        </div>
      )}
    </Shell>
  );
}
