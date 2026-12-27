"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Loader2, Play, RotateCcw, Square, SquareTerminal } from "lucide-react";
import { CodeEditor } from "@/components/code/code-editor";
import { OutputPanel, statusLabel, useRun, useRunStatus } from "@/components/live/python-runner";
import { Shell, useSaved } from "@/components/lms/lesson-blocks";
import { Button } from "@/components/ui/button";
import { sameOutput } from "@/lib/lms/blocks";
import { language as languageInfo, type LanguageId } from "@/lib/code/languages";
import { sessionFor } from "@/lib/code/sessions";
import { cn } from "@/lib/utils";

/**
 * A `playground` lesson block: starter code the learner edits and runs in their own browser (Python, JavaScript,
 * TypeScript, SQL or PostgreSQL), with an optional output check. The code is saved in this browser only. Blocks of one language on
 * a page share one session (Python variables, SQL tables), like the cells of a notebook. Syntax: docs/interactive-lessons.md.
 */
const PREFIX = "code:";

export function Playground({ title, language = "python", body, code, expect }: { title: string; language?: LanguageId; body: ReactNode; code: string; expect: string | null }) {
  const [saved, setSaved] = useSaved("playground", title);
  // Saved text carries a prefix so an emptied editor stays empty instead of jumping back to the starter code.
  const edited = saved.startsWith(PREFIX);
  const value = edited ? saved.slice(PREFIX.length) : code;
  const status = useRunStatus(language);
  const { lines, setLines, busy, run } = useRun(language);
  const info = languageInfo(language);
  const [check, setCheck] = useState<boolean | null>(null);

  async function go() {
    setCheck(null);
    const r = await run(value);
    if (expect != null && r.ok) setCheck(sameOutput(expect, r.stdout));
    else if (expect != null) setCheck(false);
  }

  return (
    <Shell icon={<SquareTerminal />} label={language === "python" ? "Try the code" : `Try the code · ${info.label}`} title={title}>
      {body}
      <div className="mt-4 flex flex-col gap-3">
        <CodeEditor language={info.monaco} label={`${info.label} code for ${title}`} value={value} onChange={(v) => { setSaved(PREFIX + v); setCheck(null); }} onRun={() => void go()}
          height={Math.min(440, Math.max(180, code.split("\n").length * 20 + 80))} />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={() => void go()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Play />} Run
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => sessionFor(language).stop()} disabled={status === "off"}>
            <Square /> Stop
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setSaved(""); setLines([]); setCheck(null); }} disabled={!edited}>
            <RotateCcw /> Reset code
          </Button>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {(status === "loading" || status === "running") && <Loader2 className="size-3.5 animate-spin" />}
            {statusLabel(status, language)}. Ctrl+Enter runs.
          </span>
        </div>
        <OutputPanel lines={lines} />
        {check != null && expect != null && (
          <div aria-live="polite" className={cn("rounded-xl border p-4 text-sm", check ? "border-success/50 bg-success/10" : "border-warning/50 bg-warning/10")}>
            <p className={cn("flex items-center gap-2 font-semibold [&_svg]:size-4", check && "text-success")}>
              {check ? <CircleCheck /> : <CircleAlert />}
              {check ? "That's the expected output." : "Not quite yet. A correct answer prints:"}
            </p>
            {!check && <pre className="mt-2 whitespace-pre-wrap rounded-md bg-background/60 p-3 font-mono text-[13px]">{expect}</pre>}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Runs in your browser and is saved in this browser only. Want more room? Open the <Link href={`/playground?lang=${language}`} target="_blank" className="text-primary hover:underline">full playground</Link>.
        </p>
      </div>
    </Shell>
  );
}
