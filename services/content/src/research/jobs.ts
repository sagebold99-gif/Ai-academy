import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { LlmOptions } from "../llm.js";
import type { Toolchain } from "../video/render.js";
import type { ResearchRepo } from "./db.js";
import { makeResearchPlan, planProblems, researchPlanSchema, segmentsOf, type Paper, type ResearchVideo } from "./plan.js";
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

export type FindStats = { found: number; queued: number; failed: number };

/**
 * R2, daily: finds this week's papers for the enabled topics (least recently used topic first), plans the best unseen
 * paper of each topic through the LLM hub and queues it as a research story + video for the C2 render job, up to the
 * daily number. A plan that fails its checks is kept as failed with the reason, and the next paper is tried.
 */
export async function runResearchFind(d: {
  repo: ResearchRepo;
  llm: LlmOptions | null;
  log: Log;
  now?: Date;
  fetchImpl?: typeof fetch;
  plan?: typeof makeResearchPlan;
  /** Model calls this run may make (the marketing share left today and the hub's room). Unset = no limit. */
  maxCalls?: number;
}): Promise<FindStats> {
  const stats: FindStats = { found: 0, queued: 0, failed: 0 };
  const cfg = await d.repo.config();
  if (!cfg.enabled) {
    d.log("research: switched off (Admin > Content > Research)");
    return stats;
  }
  if (!d.llm) {
    d.log("research: no AI model set (CONTENT_LLM_* variables); nothing planned");
    return stats;
  }
  const remaining = Math.min(cfg.per_day - cfg.queued_today, d.maxCalls ?? Infinity);
  if (remaining <= 0 || !cfg.topics.length) {
    d.log(`research: ${cfg.queued_today} queued today, ${cfg.topics.length} topics on; nothing to do`);
    return stats;
  }
  const found = await findPapers(cfg.topics, d.now ?? new Date(), { log: d.log, maxAgeDays: cfg.max_age_days, fetchImpl: d.fetchImpl });
  const ids = [...found.values()].flat().map((p) => p.id);
  const seen = await d.repo.seen([...new Set(ids)]);
  const lists = new Map(cfg.topics.map((t) => [t.id, (found.get(t.id) ?? []).filter((p) => !seen.has(p.id))]));
  stats.found = [...lists.values()].reduce((n, l) => n + l.length, 0);
  const plan = d.plan ?? makeResearchPlan;
  const used = new Set<string>();
  let tries = 0;
  // Round-robin over topics, one paper per topic per round, so one busy topic doesn't take every slot.
  for (let round = 0; round < 3 && stats.queued < remaining; round++) {
    for (const t of cfg.topics) {
      if (stats.queued >= remaining || tries >= remaining * 3) break;
      const list = lists.get(t.id) ?? [];
      const p = list.find((x) => !used.has(x.id));
      if (!p) continue;
      used.add(p.id);
      const paperId = await d.repo.addPaper({ ...p, topic: t.id, score: p.score ?? 0 });
      if (!paperId) continue;
      tries++;
      try {
        const v = await plan(p, undefined, d.llm);
        await d.repo.queue(paperId, v, v.caption, segmentsOf(v).join("\n"), d.llm.model);
        stats.queued++;
        d.log(`research: ${t.id} ${p.id} queued`);
      } catch (e) {
        await d.repo.failed(paperId, e instanceof Error ? e.message : String(e));
        stats.failed++;
        d.log(`research: ${t.id} ${p.id} plan failed (${(e instanceof Error ? e.message : String(e)).slice(0, 160)})`);
      }
    }
  }
  d.log(`research: ${stats.found} new papers seen, ${stats.queued} queued, ${stats.failed} failed`);
  return stats;
}
