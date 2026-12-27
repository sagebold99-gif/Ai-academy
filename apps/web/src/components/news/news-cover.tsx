import { Bot, BrainCircuit, Cpu, FlaskConical, Landmark, Newspaper, Palette, ShieldCheck, Terminal, type LucideIcon } from "lucide-react";
import { newsSeed, seededRandom, type NewsTopic } from "@/lib/news-topic";
import { cn } from "@/lib/utils";

/**
 * The picture at the top of a news card. Drawn here from the story's topic and id, so nothing is copied or loaded
 * from the story's source: the topic picks the colours, the icon and the kind of drawing, and the id varies the
 * drawing so neighbouring cards differ. One mark in each picture is the brand's saffron gold.
 */
const W = 320;
const H = 160;
const SAFFRON = "#F4A51C";

const LOOK: Record<NewsTopic, { icon: LucideIcon; bg: string }> = {
  safety: { icon: ShieldCheck, bg: "from-rose-600 to-orange-600" },
  agents: { icon: Bot, bg: "from-sky-600 to-indigo-700" },
  hardware: { icon: Cpu, bg: "from-slate-700 to-slate-900" },
  creative: { icon: Palette, bg: "from-fuchsia-600 to-purple-800" },
  business: { icon: Landmark, bg: "from-amber-600 to-orange-800" },
  tools: { icon: Terminal, bg: "from-blue-700 to-cyan-700" },
  research: { icon: FlaskConical, bg: "from-emerald-600 to-teal-800" },
  models: { icon: BrainCircuit, bg: "from-indigo-600 to-violet-800" },
  general: { icon: Newspaper, bg: "from-indigo-700 to-indigo-950" },
};

const r1 = (n: number) => Math.round(n * 10) / 10;
type Rand = () => number;

function rings(rand: Rand) {
  const cx = 60 + rand() * 120;
  const cy = 50 + rand() * 60;
  const out: React.ReactNode[] = [];
  for (let i = 0; i < 6; i++) {
    out.push(<circle key={i} cx={r1(cx)} cy={r1(cy)} r={16 + i * 18} fill="none" stroke="#fff" strokeOpacity={r1(0.34 - i * 0.045)} strokeWidth={1.5} />);
  }
  const pick = Math.floor(rand() * 5);
  for (let i = 0; i < 5; i++) {
    const a = rand() * Math.PI * 2;
    const r = 16 + (1 + Math.floor(rand() * 4)) * 18;
    out.push(<circle key={`n${i}`} cx={r1(cx + Math.cos(a) * r)} cy={r1(cy + Math.sin(a) * r)} r={i === pick ? 4.5 : 3} fill={i === pick ? SAFFRON : "#fff"} fillOpacity={i === pick ? 1 : 0.8} />);
  }
  return out;
}

function graph(rand: Rand) {
  const pts = Array.from({ length: 8 }, (_, i) => ({ x: 24 + (i % 4) * 62 + rand() * 34, y: 30 + Math.floor(i / 4) * 66 + rand() * 34 }));
  const out: React.ReactNode[] = [];
  for (let i = 0; i < pts.length; i++) {
    const to = [pts[(i + 1) % pts.length], pts[(i + 4) % pts.length]];
    to.forEach((b, j) => {
      if (j === 1 && rand() < 0.35) return;
      out.push(<line key={`l${i}-${j}`} x1={r1(pts[i].x)} y1={r1(pts[i].y)} x2={r1(b.x)} y2={r1(b.y)} stroke="#fff" strokeOpacity={0.28} strokeWidth={1.4} />);
    });
  }
  const pick = Math.floor(rand() * pts.length);
  pts.forEach((p, i) => out.push(<circle key={`p${i}`} cx={r1(p.x)} cy={r1(p.y)} r={i === pick ? 6 : 4.5} fill={i === pick ? SAFFRON : "#fff"} fillOpacity={i === pick ? 1 : 0.85} />));
  return out;
}

function stripes(rand: Rand) {
  const out: React.ReactNode[] = [];
  const lean = 40 + rand() * 30;
  const pick = 2 + Math.floor(rand() * 6);
  for (let i = 0; i < 11; i++) {
    const x = -40 + i * 34 + rand() * 6;
    out.push(<line key={i} x1={r1(x)} y1={H + 10} x2={r1(x + lean)} y2={-10} stroke={i === pick ? SAFFRON : "#fff"} strokeOpacity={i === pick ? 0.95 : r1(0.12 + rand() * 0.2)} strokeWidth={i === pick ? 3 : 6 + rand() * 8} strokeLinecap="round" />);
  }
  return out;
}

function circuit(rand: Rand) {
  const out: React.ReactNode[] = [];
  const pick = Math.floor(rand() * 7);
  for (let i = 0; i < 7; i++) {
    const y = 16 + i * 21 + rand() * 6;
    const x1 = 30 + rand() * 90;
    const x2 = x1 + 40 + rand() * 80;
    const y2 = y + (rand() < 0.5 ? -1 : 1) * (10 + rand() * 12);
    const end = x2 + 20 + rand() * 60;
    const colour = i === pick ? SAFFRON : "#fff";
    const o = i === pick ? 1 : 0.42;
    out.push(<polyline key={i} points={`-4,${r1(y)} ${r1(x1)},${r1(y)} ${r1(x2)},${r1(y2)} ${r1(end)},${r1(y2)}`} fill="none" stroke={colour} strokeOpacity={o} strokeWidth={1.6} strokeLinejoin="round" />);
    out.push(<rect key={`e${i}`} x={r1(end - 3.5)} y={r1(y2 - 3.5)} width={7} height={7} rx={1.5} fill={colour} fillOpacity={i === pick ? 1 : 0.8} />);
  }
  return out;
}

function scatter(rand: Rand) {
  const out: React.ReactNode[] = [];
  const lift = 0.45 + rand() * 0.35;
  const curve = (x: number) => H - 22 - Math.pow(x / W, 1.6) * (H - 44) * lift * 1.3;
  let d = "";
  for (let x = 0; x <= W; x += 16) d += `${x === 0 ? "M" : "L"}${x},${r1(curve(x))} `;
  out.push(<path key="c" d={d.trim()} fill="none" stroke={SAFFRON} strokeWidth={2.2} strokeLinecap="round" />);
  for (let i = 0; i < 30; i++) {
    const x = 8 + rand() * (W - 16);
    const y = curve(x) + (rand() - 0.5) * 46;
    out.push(<circle key={i} cx={r1(x)} cy={r1(y)} r={r1(2 + rand() * 2.4)} fill="#fff" fillOpacity={r1(0.35 + rand() * 0.45)} />);
  }
  return out;
}

function waves(rand: Rand) {
  const out: React.ReactNode[] = [];
  const pick = Math.floor(rand() * 5);
  for (let i = 0; i < 5; i++) {
    const base = 30 + i * 26;
    const amp = 8 + rand() * 16;
    const len = 60 + rand() * 70;
    const phase = rand() * Math.PI * 2;
    let d = "";
    for (let x = -10; x <= W + 10; x += 10) d += `${x === -10 ? "M" : "L"}${x},${r1(base + Math.sin(x / len * Math.PI * 2 + phase) * amp)} `;
    out.push(<path key={i} d={d.trim()} fill="none" stroke={i === pick ? SAFFRON : "#fff"} strokeOpacity={i === pick ? 1 : r1(0.25 + rand() * 0.3)} strokeWidth={i === pick ? 2.4 : 1.8} strokeLinecap="round" />);
  }
  return out;
}

function codeLines(rand: Rand) {
  const out: React.ReactNode[] = [];
  const pick = 1 + Math.floor(rand() * 6);
  for (let i = 0; i < 8; i++) {
    const y = 18 + i * 17;
    let x = 22 + Math.floor(rand() * 3) * 16;
    const parts = 1 + Math.floor(rand() * 3);
    for (let j = 0; j < parts; j++) {
      const w = 22 + rand() * 62;
      const gold = i === pick && j === 0;
      out.push(<rect key={`${i}-${j}`} x={r1(x)} y={y} width={r1(w)} height={7} rx={3.5} fill={gold ? SAFFRON : "#fff"} fillOpacity={gold ? 1 : r1(0.22 + rand() * 0.4)} />);
      x += w + 8;
    }
  }
  return out;
}

function bars(rand: Rand) {
  const out: React.ReactNode[] = [];
  const n = 10;
  const pick = n - 1 - Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const h = 22 + (i / n) * 70 + rand() * 34;
    out.push(<rect key={i} x={18 + i * 29} y={r1(H - 14 - h)} width={17} height={r1(h)} rx={3} fill={i === pick ? SAFFRON : "#fff"} fillOpacity={i === pick ? 1 : r1(0.22 + (i / n) * 0.35)} />);
  }
  out.push(<line key="base" x1={10} y1={H - 12} x2={W - 10} y2={H - 12} stroke="#fff" strokeOpacity={0.5} strokeWidth={1.5} />);
  return out;
}

function dots(rand: Rand) {
  const out: React.ReactNode[] = [];
  const pick = Math.floor(rand() * 60);
  let k = 0;
  for (let y = 16; y < H; y += 26) {
    for (let x = 16; x < W; x += 30) {
      const gold = k === pick;
      out.push(<circle key={k} cx={x} cy={y} r={gold ? 6 : r1(1.5 + rand() * 4.5)} fill={gold ? SAFFRON : "#fff"} fillOpacity={gold ? 1 : r1(0.18 + rand() * 0.4)} />);
      k++;
    }
  }
  return out;
}

const DRAW: Record<NewsTopic, (rand: Rand) => React.ReactNode[]> = {
  safety: stripes,
  agents: graph,
  hardware: circuit,
  creative: waves,
  business: bars,
  tools: codeLines,
  research: scatter,
  models: rings,
  general: dots,
};

export function NewsCover({ id, topic, className }: { id: string; topic: NewsTopic; className?: string }) {
  const look = LOOK[topic];
  const Icon = look.icon;
  return (
    <div className={cn("relative isolate aspect-[2/1] overflow-hidden bg-gradient-to-br text-white", look.bg, className)} aria-hidden>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 -z-10 size-full">
        {DRAW[topic](seededRandom(newsSeed(id)))}
      </svg>
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/30 via-transparent to-transparent" />
      <span className="absolute bottom-3 right-3 grid size-12 place-items-center rounded-xl bg-white/15 ring-1 ring-white/30 backdrop-blur-sm">
        <Icon className="size-6" strokeWidth={1.6} />
      </span>
    </div>
  );
}
