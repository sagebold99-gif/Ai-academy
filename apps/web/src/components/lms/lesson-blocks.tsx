"use client";
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Calculator, Check, CircleAlert, CircleCheck, CircleX, ListChecks, PenLine, RotateCcw, Split } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCalc, runCalc, type CalcBlock, type Rating } from "@/lib/lms/blocks";
import { cn, formatNumber } from "@/lib/utils";

export function Shell({ icon, label, title, children }: { icon: ReactNode; label: string; title: string; children: ReactNode }) {
  return (
    <section aria-label={`${label}: ${title}`} className="not-prose my-8 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      <p className="flex items-center gap-2 text-xs font-medium text-primary [&_svg]:size-4">{icon}{label}</p>
      <p className="mb-3 mt-1 text-lg font-semibold leading-snug tracking-tight">{title}</p>
      {children}
    </section>
  );
}

const RATING: Record<Rating, { label: string; icon: ReactNode; box: string; text: string }> = {
  best: { label: "Strong choice", icon: <CircleCheck />, box: "border-success/50 bg-success/10", text: "text-success" },
  ok: { label: "Workable, with a cost", icon: <CircleAlert />, box: "border-warning/50 bg-warning/10", text: "text-foreground" },
  poor: { label: "This one hurts", icon: <CircleX />, box: "border-destructive/50 bg-destructive/10", text: "text-destructive" },
};

export type Choice = { rating: Rating; text: string; feedback: ReactNode };

export function Scenario({ title, body, question, options }: { title: string; body: ReactNode; question: string; options: Choice[] }) {
  return (
    <Shell icon={<Split />} label="Your call" title={title}>
      {body}
      <Choices question={question} options={options} />
    </Shell>
  );
}

/** Pick an option and read where it leads. `children` shows under the feedback once something is picked. */
export function Choices({ question, options, children }: { question: string; options: Choice[]; children?: ReactNode }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [tried, setTried] = useState<number[]>([]);
  const pick = (i: number) => {
    setPicked(i);
    setTried((t) => (t.includes(i) ? t : [...t, i]));
  };
  const chosen = picked === null ? null : options[picked];
  return (
    <>
      <p className="mb-3 mt-4 font-medium">{question}</p>
      <div className="grid gap-2">
        {options.map((o, i) => (
          <button key={i} type="button" aria-pressed={picked === i} onClick={() => pick(i)}
            className={cn("flex items-start gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              picked === i ? RATING[o.rating].box : "border-border hover:border-primary/50 hover:bg-accent/40")}>
            <span className="grid size-5 shrink-0 place-items-center rounded-full border border-input text-xs font-medium">{String.fromCharCode(65 + i)}</span>
            <span className="flex-1">{o.text}</span>
            {tried.includes(i) && <span className="text-xs text-muted-foreground">Tried</span>}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {chosen && (
          <div className={cn("mt-4 rounded-xl border p-4", RATING[chosen.rating].box)}>
            <p className={cn("mb-1 flex items-center gap-2 text-sm font-semibold [&_svg]:size-4", RATING[chosen.rating].text)}>
              {RATING[chosen.rating].icon}{RATING[chosen.rating].label}
            </p>
            {chosen.feedback}
            {tried.length < options.length && <p className="mt-2 text-xs text-muted-foreground">Try the other choices to see where they lead.</p>}
          </div>
        )}
      </div>
      {chosen && children}
    </>
  );
}

/** Text kept in this browser only. Storage can be blocked (private windows), so failures fall back to memory. */
const memory = new Map<string, string>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function readSaved(key: string): string {
  const held = memory.get(key);
  if (held !== undefined) return held;
  let v = "";
  try { v = window.localStorage.getItem(key) ?? ""; } catch { /* blocked storage */ }
  memory.set(key, v);
  return v;
}
function save(key: string, v: string) {
  memory.set(key, v);
  try { window.localStorage.setItem(key, v); } catch { /* blocked storage */ }
  listeners.forEach((fn) => fn());
}
export function useSaved(kind: string, title: string): [string, (v: string) => void] {
  const key = `academy:${kind}:${usePathname()}:${title}`;
  const value = useSyncExternalStore(subscribe, () => readSaved(key), () => "");
  return [value, (v) => save(key, v)];
}

const MIN_WORDS = 15;

export function Practice({ title, body, answer }: { title: string; body: ReactNode; answer: ReactNode }) {
  const [text, setText] = useSaved("practice", title);
  const [open, setOpen] = useState(false);
  const id = useId();
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return (
    <Shell icon={<PenLine />} label="Write it yourself" title={title}>
      {body}
      <label htmlFor={id} className="mb-1.5 mt-4 block text-sm font-medium">Your answer</label>
      <textarea id={id} value={text} onChange={(e) => setText(e.target.value)} rows={6}
        className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant={words >= MIN_WORDS ? "default" : "outline"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? "Hide the model answer" : words >= MIN_WORDS ? "Compare with a model answer" : "Show the model answer anyway"}
        </Button>
        <p className="text-xs text-muted-foreground">{words} {words === 1 ? "word" : "words"}. Saved in this browser only.</p>
      </div>
      {open && (
        <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
          <p className="mb-2 text-sm font-semibold">Model answer</p>
          {answer}
        </div>
      )}
    </Shell>
  );
}

export function Checklist({ title, items }: { title: string; items: ReactNode[] }) {
  const [saved, setSaved] = useSaved("checklist", title);
  const done = new Set(saved ? saved.split(",").map(Number) : []);
  const toggle = (i: number) => {
    if (!done.delete(i)) done.add(i);
    setSaved([...done].join(","));
  };
  return (
    <Shell icon={<ListChecks />} label={`${items.filter((_, i) => done.has(i)).length} of ${items.length} done`} title={title}>
      <ul className="grid gap-1">
        {items.map((item, i) => (
          <li key={i}>
            <button type="button" role="checkbox" aria-checked={done.has(i)} onClick={() => toggle(i)}
              className="flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border-2", done.has(i) ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                {done.has(i) && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className={cn("flex-1", done.has(i) && "text-muted-foreground")}>{item}</span>
            </button>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

export function Calc({ block, body }: { block: CalcBlock; body: ReactNode }) {
  const start = Object.fromEntries(block.inputs.map((i) => [i.name, i.value]));
  const [values, setValues] = useState<Record<string, number>>(start);
  const id = useId();
  const results = runCalc(block, values);
  return (
    <Shell icon={<Calculator />} label="Try the numbers" title={block.title}>
      {body}
      <div className="mt-4 grid gap-4">
        {block.inputs.map((i) => (
          <div key={i.name}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <label htmlFor={`${id}-${i.name}`}>{i.label}</label>
              <span className="font-semibold tabular-nums">{formatNumber(values[i.name])}</span>
            </div>
            <input id={`${id}-${i.name}`} type="range" min={i.min} max={i.max} step={i.step} value={values[i.name]}
              onChange={(e) => setValues((v) => ({ ...v, [i.name]: Number(e.target.value) }))} className="w-full accent-primary" />
          </div>
        ))}
      </div>
      <dl aria-live="polite" className="mt-5 grid gap-2 border-t border-border pt-4">
        {block.outputs.map((o, i) => (
          <div key={o.name} className="flex items-baseline justify-between gap-3">
            <dt className="text-sm text-muted-foreground">{o.label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{formatCalc(results[i], o.unit)}</dd>
          </div>
        ))}
      </dl>
      <Button type="button" variant="ghost" size="sm" className="mt-3" onClick={() => setValues(start)}><RotateCcw /> Reset</Button>
    </Shell>
  );
}
