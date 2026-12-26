import type { Metadata } from "next";
import { PlaygroundIde } from "@/components/code/playground-ide";

export const metadata: Metadata = {
  title: "Python playground",
  description: "Write and run Python in your browser with the editor from VS Code. numpy, pandas and matplotlib included, Jupyter notebooks open too. Free, nothing to install.",
  alternates: { canonical: "/playground" },
  openGraph: { title: "Python playground", description: "Write and run Python in your browser. Free, nothing to install." },
};

/** The coding playground (docs/coding-playground.md). Everything runs in the visitor's browser, so it costs nothing to serve. */
export default function PlaygroundPage() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Python playground</h1>
        <p className="max-w-3xl text-muted-foreground">
          Write Python and run it right here. It runs in your browser, so nothing is installed and your code stays on
          your computer. numpy, pandas and matplotlib load when you import them, and you can open a Jupyter notebook too.
        </p>
      </header>
      <PlaygroundIde />
      <p className="text-xs text-muted-foreground">
        Good to know: there is no GPU, a run that takes more than a few minutes is better done in Colab, and some
        packages that need native code (such as PyTorch) don&apos;t run in a browser. Your code is saved in this browser
        only, so download it to keep a copy.
      </p>
    </div>
  );
}
