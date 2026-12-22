import { spawn } from "node:child_process";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { VIDEO } from "@academy/shared/video";
import { checkVideo, probeArgs, type Probe, type Span } from "../video/ffmpeg.js";
import { RenderError, run, type Toolchain } from "../video/render.js";
import { buildAss, type Word } from "../video/subtitles.js";
import { segmentsOf, type ResearchVideo } from "./plan.js";
import { DEFAULT_BRAND, frameSvg, sceneBounds, type Brand } from "./scenes.js";

export type ResearchRendered = { video: Buffer; cover: Buffer; duration: number; frames: number };

const filterPath = (p: string) => p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

/** FFmpeg reads raw RGB frames on stdin plus the voice-over, adds captions and the progress bar, encodes once. */
export function researchEncodeArgs(o: { audio: string; ass: string; out: string; duration: number; barColor: string }): string[] {
  const d = o.duration.toFixed(3);
  const filter = [
    `[0:v]format=yuv420p,setsar=1[bg]`,
    `color=c=${o.barColor.replace("#", "0x")}@0.95:s=${VIDEO.width}x10:r=${VIDEO.fps}:d=${d}[bar]`,
    `[bg][bar]overlay=x='-w+w*t/${d}':y=0:shortest=1[v1]`,
    `[v1]subtitles=filename='${filterPath(o.ass)}'[v]`,
  ].join(";");
  return [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${VIDEO.width}x${VIDEO.height}`, "-r", String(VIDEO.fps), "-i", "pipe:0",
    "-i", o.audio,
    "-filter_complex", filter,
    "-map", "[v]", "-map", "1:a",
    "-t", d,
    "-c:v", "libx264", "-profile:v", "high", "-level:v", "4.1", "-preset", "medium", "-crf", "21",
    "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-r", String(VIDEO.fps),
    "-g", String(VIDEO.fps * 2), "-keyint_min", String(VIDEO.fps * 2), "-sc_threshold", "0", "-flags", "+cgop",
    "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
    "-movflags", "+faststart", "-use_editlist", "0", "-map_metadata", "-1",
    o.out,
  ];
}

async function pixels(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: 72 }).flatten({ background: "#05070f" }).removeAlpha().raw().toBuffer();
}

/** Makes one animated 9:16 MP4 and its cover, then runs the same quality check as the news videos. */
export async function renderResearch(
  v: ResearchVideo,
  tools: Toolchain,
  o: { topicLabel: string; voice?: string; speed?: number; brand?: Brand; log?: (m: string) => void },
): Promise<ResearchRendered> {
  const brand = o.brand ?? DEFAULT_BRAND;
  const voice = o.voice ?? "af_heart";
  const dir = await mkdtemp(join(tmpdir(), "research-video-"));
  try {
    // 1. Voice-over, one segment per scene, and word timings.
    const planFile = join(dir, "plan.json");
    await writeFile(planFile, JSON.stringify({ segments: segmentsOf(v.plan), voice, speed: o.speed ?? 1, lang: voice.startsWith("b") ? "en-gb" : "en-us" }));
    const wav = join(dir, "voice.wav");
    const timingFile = join(dir, "timing.json");
    await run(tools.python, [tools.narrateScript, "--in", planFile, "--model-dir", tools.modelDir, "--out-wav", wav, "--out-json", timingFile, "--whisper-model", tools.whisperModel], 15 * 60_000);
    const timing = JSON.parse(await readFile(timingFile, "utf8")) as { duration: number; rms_db: number; segments: Span[]; words: Word[] };
    if (timing.segments.length !== v.plan.scenes.length) throw new RenderError("voice-over lost a scene");
    const ass = join(dir, "captions.ass");
    await writeFile(ass, buildAss(timing.words, { highlight: "#FACC15", font: "Inter" }));

    // 2. Frames straight into FFmpeg.
    const bounds = sceneBounds(timing.segments, timing.duration);
    const total = Math.ceil(timing.duration * VIDEO.fps);
    const out = join(dir, "video.mp4");
    const ff = spawn(tools.ffmpeg, researchEncodeArgs({ audio: wav, ass, out, duration: timing.duration, barColor: brand.accent }), { stdio: ["pipe", "ignore", "pipe"] });
    let err = "";
    ff.stderr.on("data", (d: Buffer) => { if (err.length < 4000) err += d.toString(); });
    const done = new Promise<void>((resolve, reject) => {
      ff.on("error", (e) => reject(new RenderError(`ffmpeg could not start: ${e.message}`)));
      ff.on("close", (code) => (code === 0 ? resolve() : reject(new RenderError(`ffmpeg exited ${code}: ${err.trim().split("\n").slice(-3).join(" ").slice(0, 300)}`))));
    });
    let pipeError: Error | null = null;
    ff.stdin.on("error", (e) => { pipeError = e; });
    const write = (buf: Buffer) => new Promise<void>((resolve, reject) => {
      if (pipeError) return reject(new RenderError(`ffmpeg stopped reading frames: ${pipeError.message}`));
      if (ff.stdin.write(buf)) resolve();
      else ff.stdin.once("drain", resolve);
    });
    const batch = 6;
    for (let f = 0; f < total; f += batch) {
      const n = Math.min(batch, total - f);
      const bufs = await Promise.all(Array.from({ length: n }, (_, k) => pixels(frameSvg(v, bounds, (f + k) / VIDEO.fps, o.topicLabel, brand))));
      for (const b of bufs) await write(b);
      if (o.log && f % (VIDEO.fps * 10) === 0) o.log(`frames ${f}/${total}`);
    }
    ff.stdin.end();
    await done;

    // 3. Cover (the title scene once the headline is in) and the check.
    const cover = await sharp(Buffer.from(frameSvg(v, bounds, Math.min(2.2, bounds[1] ?? 2.2), o.topicLabel, brand)), { density: 72 })
      .flatten({ background: "#05070f" }).jpeg({ quality: 88, chromaSubsampling: "4:2:0" }).toBuffer();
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
    return { video: await readFile(out), cover, duration: Number(probe.format?.duration ?? timing.duration), frames: total };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
