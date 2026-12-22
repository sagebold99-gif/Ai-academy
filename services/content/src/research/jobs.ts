import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { LlmOptions } from "../llm.js";
import type { Toolchain } from "../video/render.js";
import { makeResearchPlan, planProblems, researchPlanSchema, type Paper, type ResearchVideo } from "./plan.js";
import { renderResearch } from "./render.js";
import { findPapers } from "./sources.js";
import { topicById, type Topic } from "./topics.js";

type Log = (m: string) => void;

/** A saved sample: the paper's facts, the plan, and the paper text the plan was checked against. */
type SampleFile = { paper: Omit<Paper, "abstract"> & { abstract?: string }; plan: unknown; source?: string };

async function writeOut(outDir: string, name: string, v: ResearchVideo, out: { video: Buffer; cover: Buffer; duration: number }, extra: Record<string, unknown> = {}): Promise<void> {
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, `${name}.mp4`), out.video);
  await writeFile(join(outDir, `${name}-cover.jpg`), out.cover);
  await writeFile(join(outDir, `${name}-caption.txt`), `${v.plan.caption}\n\nPaper: ${v.paper.url}\nVoice is AI-generated.\n`);
  await writeFile(join(outDir, `${name}.json`), `${JSON.stringify({ ...v, ...extra }, null, 2)}\n`);
}

/**
 * Renders saved plans (services/content/research-samples/*.json) without a model or a database: the quickest way to
 * check how the videos look and sound. Each plan is checked against its saved paper text first.
 */
export async function runResearchRender(d: { tools: Toolchain; dir: string; outDir: string; voice: string; only?: string[]; log: Log }): Promise<void> {
  const files = (await readdir(d.dir)).filter((f) => f.endsWith(".json")).sort();
  for (const f of files) {
    const name = basename(f, ".json");
    if (d.only?.length && !d.only.includes(name)) continue;
    const raw = JSON.parse(await readFile(join(d.dir, f), "utf8")) as SampleFile;
    const plan = researchPlanSchema.parse(raw.plan);
    const problems = planProblems(plan, `${raw.paper.title}\n${raw.paper.abstract ?? ""}\n${raw.source ?? ""}`);
    if (problems.length) {
      d.log(`${name}: skipped, plan fails checks: ${problems.join("; ")}`);
      continue;
    }
    const v: ResearchVideo = { paper: raw.paper, plan };
    const topic = topicById(raw.paper.topic);
    const out = await renderResearch(v, d.tools, { topicLabel: topic?.label ?? raw.paper.topic, voice: d.voice, log: (m) => d.log(`${name}: ${m}`) });
    await writeOut(d.outDir, name, v, out);
    d.log(`${name}: ${out.duration.toFixed(1)} s, ${(out.video.length / 1048576).toFixed(1)} MB`);
  }
}

/**
 * The end-to-end sample run, with no database and nothing posted: find this week's papers for each topic, take the
 * best one, ask the model through the LLM hub for a plan, check it, and render the video into `outDir`.
 */
export async function runResearchSample(d: { tools: Toolchain; topics: Topic[]; llm: LlmOptions | null; outDir: string; voice: string; perTopic: number; log: Log; now?: Date }): Promise<number> {
  if (!d.llm) {
    d.log("no AI model set (CONTENT_LLM_* variables): only the saved sample plans can be rendered (research-render)");
    return 0;
  }
  const found = await findPapers(d.topics, d.now ?? new Date(), { log: d.log });
  let made = 0;
  for (const t of d.topics) {
    const papers = (found.get(t.id) ?? []).slice(0, d.perTopic);
    if (!papers.length) d.log(`${t.id}: no recent paper found`);
    for (const p of papers) {
      try {
        const plan = await makeResearchPlan(p, undefined, d.llm);
        const v: ResearchVideo = { paper: { ...p }, plan };
        const out = await renderResearch(v, d.tools, { topicLabel: t.label, voice: d.voice });
        await writeOut(d.outDir, `${t.id}-${p.id}`, v, out, { abstract: p.abstract });
        d.log(`${t.id}: ${p.id} rendered, ${out.duration.toFixed(1)} s`);
        made++;
      } catch (e) {
        d.log(`${t.id}: ${p.id} failed: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`);
      }
    }
  }
  return made;
}
