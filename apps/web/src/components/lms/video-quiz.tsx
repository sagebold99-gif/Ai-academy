"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Play, Video } from "lucide-react";
import { Choices, Shell, type Choice } from "@/components/lms/lesson-blocks";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type VideoQuizCueView = { at: number; question: string; options: Choice[] };

/** 41.2 -> "0:41" */
export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * A course video that pauses at each cue for a multiple-choice question. The learner picks, reads the feedback, then
 * presses Continue. A cue fires when playback runs across its time. Seeking never fires one: seeking forward past a cue
 * skips it, and seeking back to before a cue lets it fire again when playback reaches it. Nothing is saved or sent.
 */
export function VideoQuiz({ title, src, poster, cues }: { title: string; src: string; poster: string | null; cues: VideoQuizCueView[] }) {
  const video = useRef<HTMLVideoElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const last = useRef(0); // where playback was at the previous timeupdate
  const [active, setActive] = useState<number | null>(null);
  const [shown, setShown] = useState(0); // counts stops, so a cue that fires again starts with no choice picked
  const [answered, setAnswered] = useState<number[]>([]);

  useEffect(() => {
    if (active !== null) panel.current?.focus();
  }, [active, shown]);

  const onTime = () => {
    const v = video.current;
    if (!v) return;
    const now = v.currentTime;
    const before = last.current;
    last.current = now;
    if (v.seeking || v.paused) return;
    const cue = cues.findIndex((c) => before < c.at && c.at <= now);
    if (cue < 0) return;
    last.current = cues[cue].at; // a later cue in the same jump waits for the next run
    v.pause();
    setActive(cue);
    setShown((n) => n + 1);
  };
  const onSeek = () => {
    if (video.current) last.current = video.current.currentTime;
  };
  const resume = () => {
    const v = video.current;
    if (active !== null) setAnswered((a) => (a.includes(active) ? a : [...a, active]));
    setActive(null);
    if (!v) return;
    v.focus();
    void v.play().catch(() => { /* the browser wants a tap on the video's own button */ });
  };

  const cue = active === null ? null : cues[active];
  const best = cue ? cue.options.flatMap((o, i) => (o.rating === "best" ? [String.fromCharCode(65 + i)] : [])) : [];

  return (
    <Shell icon={<Video />} label="Video with questions" title={title}>
      <video ref={video} src={src} poster={poster ?? undefined} controls playsInline preload="metadata"
        onTimeUpdate={onTime} onSeeking={onSeek} onSeeked={onSeek} aria-label={`Video: ${title}`}
        className="aspect-video w-full rounded-xl bg-black" />
      {cue && active !== null && (
        <div ref={panel} tabIndex={-1} role="group" aria-label={`Question ${active + 1} of ${cues.length}`}
          className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <p className="text-xs font-medium text-primary">Question {active + 1} of {cues.length} · {clock(cue.at)} · the video is paused</p>
          <Choices key={shown} question={cue.question} options={cue.options}>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted-foreground">{`${best.length > 1 ? "Strongest choices" : "Strongest choice"}: ${best.join(", ")}`}</p>
              <Button type="button" onClick={resume}><Play /> Continue the video</Button>
            </div>
          </Choices>
        </div>
      )}
      <div className="mt-4 text-sm">
        <p className="text-muted-foreground">{`${cues.length} ${cues.length === 1 ? "question" : "questions"} in this video. It stops for each one.`}</p>
        <ol className="mt-2 grid gap-1">
          {cues.map((c, i) => (
            <li key={i} className={cn("flex items-start gap-2", active === i && "font-medium")}>
              <span className="w-10 shrink-0 tabular-nums text-muted-foreground">{clock(c.at)}</span>
              <span className="min-w-0 flex-1 break-words">{c.question}</span>
              {answered.includes(i) && <><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" /><span className="sr-only">Answered</span></>}
            </li>
          ))}
        </ol>
      </div>
    </Shell>
  );
}
