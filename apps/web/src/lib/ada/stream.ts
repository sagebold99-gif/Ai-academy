import { HANDOFF_MARK } from "./prompt";

// Streaming helpers. Pure: tests/ada-stream.test.ts.

/**
 * Removes Ada's help-desk marker from streamed text. Text that might be the start of the marker is held back until
 * the next piece shows it isn't, so the person never sees part of it. `found` says whether the marker came.
 */
export function markerFilter(mark = HANDOFF_MARK) {
  let held = "";
  let found = false;
  return {
    push(piece: string): string {
      held += piece;
      let i = held.indexOf(mark);
      while (i >= 0) {
        found = true;
        held = held.slice(0, i) + held.slice(i + mark.length);
        i = held.indexOf(mark);
      }
      // Keep back the longest end of `held` that is a start of the marker.
      let keep = 0;
      for (let n = Math.min(mark.length - 1, held.length); n > 0; n--) {
        if (held.endsWith(mark.slice(0, n))) { keep = n; break; }
      }
      const out = held.slice(0, held.length - keep);
      held = held.slice(held.length - keep);
      return out;
    },
    end(): string {
      const out = held;
      held = "";
      return out;
    },
    get found() { return found; },
  };
}

/** Reads an OpenAI-style server-sent event stream and yields the text pieces. */
export async function* sseText(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl = buf.indexOf("\n");
      while (nl >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        nl = buf.indexOf("\n");
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        try {
          const piece = (JSON.parse(data) as { choices?: { delta?: { content?: string | null } }[] }).choices?.[0]?.delta?.content;
          if (piece) yield piece;
        } catch {
          // A line that isn't JSON (a comment or keep-alive) carries no text.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
