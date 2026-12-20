import { REEL_LIMITS, VIDEO } from "@academy/shared/video";

export type Span = { start: number; end: number };

/**
 * How long each card shows. Card i covers segment i; the first card starts at 0 and the last
 * card runs to the end of the audio, so cards change in the pauses between sentences.
 */
export function cardDurations(spans: readonly Span[], total: number): number[] {
  if (spans.length === 0) return [total];
  const cuts = spans.slice(1).map((s, i) => (spans[i]!.end + s.start) / 2);
  const bounds = [0, ...cuts, total];
  return bounds.slice(1).map((b, i) => Math.max(0.5, Number((b - bounds[i]!).toFixed(3))));
}

/** FFmpeg concat-demuxer list: each still image with its duration (the last one repeated, as FFmpeg needs). */
export function concatList(images: readonly string[], durations: readonly number[]): string {
  const esc = (p: string) => p.replace(/'/g, "'\\''");
  const lines: string[] = ["ffconcat version 1.0"];
  images.forEach((img, i) => {
    lines.push(`file '${esc(img)}'`, `duration ${durations[i]!.toFixed(3)}`);
  });
  lines.push(`file '${esc(images[images.length - 1]!)}'`);
  return `${lines.join("\n")}\n`;
}

/** Filter-graph paths are quoted for FFmpeg's option parser. */
const filterPath = (p: string) => p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

/**
 * One FFmpeg run: cards + voice + a thin progress bar at the top + word captions, encoded once to
 * a file inside both Instagram Reels' and YouTube Shorts' specs (H.264 High, 1080x1920, 30 fps,
 * closed GOP, 4:2:0, AAC 48 kHz stereo 128 kbps, moov atom first, no edit lists).
 */
export function renderArgs(o: { list: string; audio: string; ass: string; out: string; duration: number; barColor?: string }): string[] {
  const d = o.duration.toFixed(3);
  const bar = (o.barColor ?? "#FFFFFF").replace("#", "0x");
  const filter = [
    `[0:v]fps=${VIDEO.fps},scale=${VIDEO.width}:${VIDEO.height}:flags=lanczos,format=yuv420p,setsar=1[bg]`,
    `color=c=${bar}@0.9:s=${VIDEO.width}x10:r=${VIDEO.fps}:d=${d}[bar]`,
    `[bg][bar]overlay=x='-w+w*t/${d}':y=0:shortest=1[v1]`,
    `[v1]subtitles=filename='${filterPath(o.ass)}'[v]`,
  ].join(";");
  return [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "concat", "-safe", "0", "-i", o.list,
    "-i", o.audio,
    "-filter_complex", filter,
    "-map", "[v]", "-map", "1:a",
    "-t", d,
    "-c:v", "libx264", "-profile:v", "high", "-level:v", "4.1", "-preset", "medium", "-crf", "23",
    "-maxrate", "8M", "-bufsize", "16M", "-pix_fmt", "yuv420p", "-r", String(VIDEO.fps),
    "-g", String(VIDEO.fps * 2), "-keyint_min", String(VIDEO.fps * 2), "-sc_threshold", "0", "-flags", "+cgop",
    "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2",
    "-movflags", "+faststart", "-use_editlist", "0", "-map_metadata", "-1",
    o.out,
  ];
}

export const probeArgs = (file: string) => ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file];

type ProbeStream = {
  codec_type?: string; codec_name?: string; profile?: string; width?: number; height?: number; pix_fmt?: string;
  r_frame_rate?: string; sample_rate?: string; channels?: number; field_order?: string;
};
export type Probe = { streams?: ProbeStream[]; format?: { format_name?: string; duration?: string; size?: string; bit_rate?: string } };

const fps = (r?: string) => {
  const [n, d] = (r ?? "0/1").split("/").map(Number);
  return d ? n! / d : 0;
};

/**
 * The automatic check before review. Returns what is wrong; an empty list means the file meets
 * Instagram's Reels spec and our own limits. `head` is the start of the file (moov must come first).
 */
export function checkVideo(probe: Probe, head: Buffer, rmsDb: number): string[] {
  const problems: string[] = [];
  const v = probe.streams?.find((s) => s.codec_type === "video");
  const a = probe.streams?.find((s) => s.codec_type === "audio");
  const f = probe.format ?? {};
  if (!/mp4|mov/.test(f.format_name ?? "")) problems.push("not an MP4 file");
  if (!v) problems.push("no video track");
  else {
    if (v.codec_name !== "h264") problems.push(`video codec is ${v.codec_name}, not H.264`);
    if (v.width !== VIDEO.width || v.height !== VIDEO.height) problems.push(`size is ${v.width}x${v.height}, not 1080x1920`);
    if (v.pix_fmt !== "yuv420p") problems.push(`pixel format is ${v.pix_fmt}, not 4:2:0`);
    const rate = fps(v.r_frame_rate);
    if (rate < 23 || rate > 60) problems.push(`frame rate ${rate.toFixed(2)} is outside 23 to 60`);
    if (v.field_order && v.field_order !== "progressive" && v.field_order !== "unknown") problems.push("video is interlaced");
  }
  if (!a) problems.push("no audio track");
  else {
    if (a.codec_name !== "aac") problems.push(`audio codec is ${a.codec_name}, not AAC`);
    if (Number(a.sample_rate) > 48000) problems.push("audio sample rate is over 48 kHz");
    if ((a.channels ?? 0) < 1 || (a.channels ?? 0) > 2) problems.push("audio must be mono or stereo");
  }
  const duration = Number(f.duration);
  if (!(duration >= REEL_LIMITS.minSeconds && duration <= REEL_LIMITS.maxSeconds)) {
    problems.push(`length ${Number.isFinite(duration) ? duration.toFixed(1) : "?"} s is outside ${REEL_LIMITS.minSeconds} to ${REEL_LIMITS.maxSeconds} s`);
  }
  if (Number(f.size) > REEL_LIMITS.maxBytes) problems.push(`file is ${(Number(f.size) / 1048576).toFixed(1)} MB, over 45 MB`);
  if (Number(f.bit_rate) > REEL_LIMITS.maxBitrate) problems.push("bit rate is over 25 Mbps");
  const moov = head.indexOf("moov");
  const mdat = head.indexOf("mdat");
  if (moov < 0 || (mdat >= 0 && mdat < moov)) problems.push("moov atom is not at the front of the file");
  if (rmsDb < -45) problems.push("the voice-over is silent");
  return problems;
}
