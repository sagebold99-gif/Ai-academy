"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import type { OnMount } from "@monaco-editor/react";
import { CodeBox } from "@/components/code/code-box";

/**
 * Monaco, the editor inside VS Code, for the coding playground (docs/coding-playground.md).
 * Monaco loads from the jsDelivr CDN in the learner's browser the first time an editor shows (about 3 MB, then
 * cached), so it adds nothing to our bundle or our Vercel bill. Until it loads, on phones and tablets (Monaco is
 * built for a mouse and keyboard) and if the CDN can't be reached, the plain code box is shown instead. The text
 * is the same either way, so nothing typed is lost when Monaco takes over.
 */
export const MONACO_VERSION = "0.55.1";
const MONACO_VS = `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}/min/vs`;

const Monaco = dynamic(() => import("@monaco-editor/react").then((m) => m.Editor), { ssr: false });

type LoadState = "idle" | "ready" | "failed";
let loadState: LoadState = "idle";
let loading: Promise<void> | null = null;
const loadListeners = new Set<() => void>();
const setLoad = (s: LoadState) => {
  loadState = s;
  loadListeners.forEach((fn) => fn());
};

/** Loads Monaco once per page. Gives up after 20 seconds so a blocked CDN never leaves a blank box. */
function loadMonaco(): void {
  if (loading) return;
  loading = (async () => {
    try {
      const { loader } = await import("@monaco-editor/react");
      loader.config({ paths: { vs: MONACO_VS } });
      await Promise.race([
        loader.init(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Monaco took too long")), 20_000)),
      ]);
      setLoad("ready");
    } catch {
      setLoad("failed");
    }
  })();
}

function useMonacoState(): LoadState {
  return useSyncExternalStore(
    (fn) => { loadListeners.add(fn); return () => { loadListeners.delete(fn); }; },
    () => loadState,
    () => "idle" as LoadState,
  );
}

/** True on touch-first devices, where the plain box is easier to use than Monaco. */
function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    (fn) => {
      const mq = window.matchMedia("(pointer: coarse)");
      mq.addEventListener("change", fn);
      return () => mq.removeEventListener("change", fn);
    },
    () => window.matchMedia("(pointer: coarse)").matches,
    () => false,
  );
}

export function CodeEditor({
  value,
  onChange,
  onRun,
  label,
  height = 260,
  language = "python",
}: {
  value: string;
  onChange: (v: string) => void;
  onRun?: () => void;
  label: string;
  /** Pixels, or any CSS height such as "60vh". */
  height?: number | string;
  language?: string;
}) {
  const coarse = useCoarsePointer();
  const state = useMonacoState();
  const { resolvedTheme } = useTheme();
  // Monaco keeps the command it was given at mount, so it calls the latest onRun through a ref.
  const runRef = useRef(onRun);
  useEffect(() => { runRef.current = onRun; });

  useEffect(() => {
    if (!coarse) loadMonaco();
  }, [coarse]);

  const onMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current?.());
  };

  const rows = typeof height === "number" ? Math.max(4, Math.round(height / 21)) : 14;
  const fallback = <CodeBox label={label} value={value} onChange={onChange} onRun={onRun} rows={rows} />;
  if (coarse || state !== "ready") return fallback;

  return (
    <div className="overflow-hidden rounded-md border border-input focus-within:ring-2 focus-within:ring-ring" style={{ height }}>
      <Monaco
        height="100%"
        language={language}
        value={value}
        onChange={(v) => onChange(v ?? "")}
        onMount={onMount}
        theme={resolvedTheme === "dark" ? "vs-dark" : "light"}
        loading={fallback}
        options={{
          ariaLabel: label,
          fontSize: 13,
          lineNumbersMinChars: 3,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          automaticLayout: true,
          tabSize: 4,
          insertSpaces: true,
          wordWrap: "on",
          padding: { top: 8, bottom: 8 },
          renderLineHighlight: "line",
          fixedOverflowWidgets: true,
        }}
      />
    </div>
  );
}
