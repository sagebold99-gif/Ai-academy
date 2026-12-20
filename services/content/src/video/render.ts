import { spawn } from "node:child_process";
import { mkdtemp, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { slideSvg, type SlideBrand, type SlideInput } from "@academy/shared/video";
import { buildAss, type Word } from "./subtitles.js";
import { cardDurations, checkVideo, concatList, probeArgs, renderArgs, type Probe, type Span } from "./ffmpeg.js";
import type { VideoPlan } from "./plan.js";

/** Where the tools live. The workflow installs them; see .github/workflows/content-video.yml. */
export type Toolchain = {
  python: string;
  narrateScript: string;
  modelDir: string;
  whisperModel: string;
  ffmpeg: string;
  ffprobe: string;
};

export type RenderInput = {
  plan: VideoPlan;
  brand: SlideBrand;
  label: string;
  cta: string;
  voice: string;
  speed: number;
};

export type Rendered = { video: Buffer; cover: Buffer; duration: number; words: number };

export class RenderError extends Error {}

/** Runs a program without a shell; output is kept short and never includes file contents. */
export function run(cmd: string, args: readonly string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout?.on("data", (d: Buffer) => { if (out.length < 200_000) out += d.toString(); });
    child.stderr?.on("data", (d: Buffer) => { if (err.length < 4_000) err += d.toString(); });
    child.on("error", (e) => { clearTimeout(timer); reject(new RenderError(`${cmd} could not start: ${e.message}`)); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new RenderError(`${cmd.split("/").pop()} ${signal ? `stopped (${signal})` : `exited ${code}`}: ${err.trim().split("\n").slice(-3).join(" ").slice(0, 300)}`));
    });
  });
}

export function slidesFor(plan: VideoPlan, label: string, cta: string): SlideInput[] {
  return [
    { kind: "title", label, headline: plan.headline },
    ...plan.points.map((text, i) => ({ kind: "point" as const, index: i + 1, total: plan.points.length, text })),
    { kind: "end", line: plan.headline, cta },
  ];
}

/** Makes one 9:16 MP4 and its cover from a plan, then checks the file. Throws RenderError with the step that failed. */
export async function renderVideo(input: RenderInput, tools: Toolchain): Promise<Rendered> {
  const dir = await mkdtemp(join(tmpdir(), "content-video-"));
  try {
    // 1. Voice and word timings.
    const planFile = join(dir, "plan.json");
    await writeFile(planFile, JSON.stringify({ segments: input.plan.segments, voice: input.voice, speed: input.speed, lang: input.voice.startsWith("b") ? "en-gb" : "en-us" }));
    const wav = join(dir, "voice.wav");
    const timingFile = join(dir, "timing.json");
    await run(tools.python, [
      tools.narrateScript, "--in", planFile, "--model-dir", tools.modelDir,
      "--out-wav", wav, "--out-json", timingFile, "--whisper-model", tools.whisperModel,
    ], 15 * 60_000);
    const timing = JSON.parse(await readFile(timingFile, "utf8")) as { duration: number; rms_db: number; segments: Span[]; words: Word[] };
    if (timing.segments.length !== input.plan.segments.length) throw new RenderError("voice-over lost a segment");

    // 2. Cards: one PNG per segment, and the cover from the title card.
    const slides = slidesFor(input.plan, input.label, input.cta);
    const images: string[] = [];
    for (const [i, s] of slides.entries()) {
      const file = join(dir, `card-${i}.png`);
      await sharp(Buffer.from(slideSvg(s, input.brand)), { density: 72 }).png().toFile(file);
      images.push(file);
    }
    const cover = await sharp(Buffer.from(slideSvg(slides[0]!, input.brand)), { density: 72 })
      .flatten({ background: "#0f172a" }).jpeg({ quality: 88, chromaSubsampling: "4:2:0" }).toBuffer();

    // 3. Captions and the timeline.
    const ass = join(dir, "captions.ass");
    await writeFile(ass, buildAss(timing.words));
    const list = join(dir, "cards.txt");
    await writeFile(list, concatList(images, cardDurations(timing.segments, timing.duration)));

    // 4. One encode, then the check.
    const out = join(dir, "video.mp4");
    await run(tools.ffmpeg, renderArgs({ list, audio: wav, ass, out, duration: timing.duration }), 15 * 60_000);
    const probe = JSON.parse(await run(tools.ffprobe, probeArgs(out), 60_000)) as Probe;
    const head = Buffer.alloc(64 * 1024);
    const fh = await open(out, "r");
    try {
      await fh.read(head, 0, head.length, 0);
    } finally {
      await fh.close();
    }
    const problems = checkVideo(probe, head, timing.rms_db);
    if (problems.length) throw new RenderError(`quality check: ${problems.join("; ")}`);
    if ((await stat(out)).size === 0) throw new RenderError("empty video file");
    return { video: await readFile(out), cover, duration: Number(probe.format?.duration ?? timing.duration), words: timing.words.length };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
