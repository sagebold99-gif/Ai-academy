import type { NewsTopic } from "@/lib/news-topic";

/**
 * Picks the picture of a news story from its own words (/news). The pictures are drawings of ours in
 * `public/news-covers/<scene>.svg` (brand/card-pictures/news.py): no image is copied or loaded from the story's
 * source, and a new story gets one without anybody drawing it. Pure and client-safe.
 */

/** Every picture, with the words a screen reader says for it. */
export const NEWS_SCENES = {
  agents: "Two robots writing one page together",
  animation: "A film strip of a bird in flight, frame by frame",
  chip: "A computer chip with a small network of dots inside",
  code: "A code editor and a command window",
  "data-center": "Server racks and a delivery truck",
  education: "An open book under a graduation cap",
  energy: "Wind turbines and the sun powering servers",
  guardrail: "A worried robot on a road between two guardrails",
  image: "A picture being painted",
  jobs: "A briefcase and a robot trading places",
  laptop: "A laptop running a model of its own, away from the cloud",
  law: "A legal paper and a pair of scales",
  medical: "A medical chart, a stethoscope and a chat message",
  model: "A question going through a network and coming out as an answer",
  money: "Coins beside a rising chart",
  music: "Music notes coming out of a code window",
  "music-stop": "Music notes coming out of a code window, with a stop sign",
  news: "A newspaper with a robot on the front page",
  phone: "A phone with apps and chat messages",
  piano: "A music keyboard and notes",
  "piano-stop": "A music keyboard and notes, with a stop sign",
  research: "A research paper under a magnifying glass",
  robotics: "A robot arm stacking boxes",
  sandbox: "Two robots, each inside a sandbox of its own",
  science: "A strand of DNA and a lab flask",
  search: "A web page under a magnifying glass",
  security: "A shield and a lock with two bugs outside",
  voice: "A microphone and sound waves",
  whirl: "A small robot being pulled toward a whirlpool",
} as const satisfies Record<string, string>;

export type NewsScene = keyof typeof NEWS_SCENES;

/** The picture for a story whose words match none of the rules below. */
const TOPIC_SCENE: Record<NewsTopic, NewsScene> = {
  safety: "guardrail",
  agents: "agents",
  hardware: "chip",
  creative: "image",
  business: "money",
  tools: "code",
  research: "research",
  models: "model",
  general: "news",
};

/** For the music pictures: the story is about something no longer allowed. */
const STOPPED = /\b(ban|bans|banned|banning|refus\w*|block(s|ed|ing)?|prohibit\w*|restrict\w*|stop(s|ped)?)\b/;

// On a tie the earlier picture wins, so the particular ones come first and the broad ones last.
const RULES: readonly (readonly [NewsScene, RegExp])[] = [
  ["laptop", /\b(laptops?|on-device|locally|local (models?|ai|llms?)|consumer hardware|desktops?)\b/g],
  ["medical", /\b(medical|medicine|health\w*|patients?|doctors?|clinic\w*|hospitals?|diagnos\w*|therap\w*)\b/g],
  ["data-center", /\b(data ?cent(er|re)s?|supply chains?|servers?|cloud|infrastructure|logistics|warehouses?)\b/g],
  ["sandbox", /\b(sandbox\w*|containers?|isolat\w*|firecracker|gvisor|microvms?)\b/g],
  ["whirl", /\b(evil|attractors?|misalign\w*|decepti\w*|deceiv\w*|scheming|rogue|sycophan\w*|hallucinat\w*|delusion\w*)\b/g],
  ["piano", /\b(midi|notation|pianos?|melod\w*|instruments?)\b/g],
  ["music", /\b(music\w*|songs?|compos(e|es|ed|er|ers|ing)|albums?)\b/g],
  ["animation", /\b(animat\w*|videos?|films?|movies?|cinema|frames?)\b/g],
  ["voice", /\b(voices?|speech|audio|podcasts?|transcri\w*|spoken|dubbing)\b/g],
  ["image", /\b(images?|photos?|pictures?|paint\w*|art|artists?|artworks?|draw(s|ing|ings)?|designers?)\b/g],
  ["robotics", /\b(robots?|robotics?|humanoids?|drones?|self-driving|autonomous (cars?|vehicles?)|factor(y|ies))\b/g],
  ["energy", /\b(energy|electricity|power (grid|plants?|demand|use)|nuclear|solar|climate|emissions?|carbon)\b/g],
  ["security", /\b(security|vulnerab\w*|attacks?|attackers?|hack\w*|malware|jailbreak\w*|exploits?|breach\w*|prompt injection|phishing|cyber\w*)\b/g],
  ["law", /\b(regulat\w*|laws?|lawsuits?|courts?|judges?|copyright\w*|sue[ds]?|legal|legislat\w*|senate|parliament|eu ai act|antitrust|treat(y|ies))\b/g],
  ["money", /\b(funding|raises?|raised|billions?|millions?|valuation|ipo|revenue|profits?|acquir\w*|acquisitions?|investors?|invest\w*|pric(e|es|ing)|costs?)\b/g],
  ["science", /\b(proteins?|dna|genom\w*|drugs?|biolog\w*|chemi\w*|physics|molecul\w*|materials|scientists?|mathemati\w*|theorems?)\b/g],
  ["chip", /\b(gpus?|tpus?|chips?|nvidia|jensen huang|amd|tsmc|intel|semiconductors?|compute)\b/g],
  ["education", /\b(schools?|teachers?|classrooms?|universit(y|ies)|educat\w*|homework|exams?|tutor\w*)\b/g],
  ["jobs", /\b(jobs?|layoffs?|laid off|hiring|workforce|workers?|unemploy\w*|careers?|salar(y|ies))\b/g],
  ["phone", /\b(phones?|smartphones?|iphones?|android|ios|mobile|whatsapp|siri)\b/g],
  ["search", /\b(search|browsers?|web ?pages?|seo|crawl\w*)\b/g],
  ["agents", /\b(agents?|agentic|multi-agent|mcp|adk|orchestrat\w*)\b/g],
  ["guardrail", /\b(guardrails?|safe|unsafe|safety|alignment|rules?|paranoi\w*|risks?|ethic\w*|harm\w*|refusals?)\b/g],
  ["code", /\b(code|coding|codex|developers?|github|sdks?|apis?|programm\w*|compilers?|frameworks?|open[- ]source)\b/g],
  ["research", /\b(papers?|arxiv|stud(y|ies)|research\w*|benchmarks?|experiments?|evaluat\w*)\b/g],
  ["model", /\b(models?|llms?|gpt\S*|claude|gemini|llama|mistral|weights|fine-tun\w*|tokens?|chatbots?)\b/g],
];

// Feeds use typographic hyphens ("data‑center"); the rules are written with plain ones.
const plain = (s: string) => s.toLowerCase().replace(/[\u2010-\u2015]/g, "-").replace(/-(?=cent(er|re))/g, " ");

/** The write-ups often close with what the news means for learners; that says nothing about the story itself. */
const withoutLearnerLines = (s: string) =>
  s.split(/(?<=[.!?])\s+/).filter((line) => !/\b(learners?|students?)\b/i.test(line)).join(" ");

function ranked(text: string, stopped: boolean): NewsScene[] {
  return RULES.map(([scene, re]) => ({ scene, hits: text.match(re)?.length ?? 0 }))
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map(({ scene }) => (stopped && (scene === "music" || scene === "piano") ? `${scene}-stop` as const : scene));
}

/** The pictures that fit a story, best first: the headline's words, then the write-up's, then its topic's own. */
export function scenesFor(story: { headline: string; summary?: string; topic: NewsTopic }): NewsScene[] {
  const headline = plain(story.headline);
  const summary = plain(withoutLearnerLines(story.summary ?? ""));
  const stopped = STOPPED.test(headline);
  return [...new Set([...ranked(headline, stopped), ...ranked(summary, stopped), TOPIC_SCENE[story.topic]])];
}

/** How many cards stand side by side on a wide screen: no picture shows twice within them if another one fits. */
const IN_VIEW = 3;

/**
 * Gives each story of a row its picture. `stories` is newest first, as the page shows them. The picks run from the
 * oldest story to the newest, so a card keeps its picture when a newer story arrives.
 */
export function withScenes<T extends { headline: string; summary?: string; topic: NewsTopic }>(stories: readonly T[]): (T & { scene: NewsScene })[] {
  const picked: NewsScene[] = [];
  const out = [...stories].reverse().map((story) => {
    const fits = scenesFor(story);
    const near = picked.slice(-(IN_VIEW - 1));
    const scene = fits.find((s) => !near.includes(s)) ?? fits[0];
    picked.push(scene);
    return { ...story, scene };
  });
  return out.reverse();
}
