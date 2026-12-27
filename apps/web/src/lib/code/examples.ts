/** Small programs to start from, by language. Each runs as it is, with nothing to install. */
export const EXAMPLES = [
  {
    id: "hello", lang: "python",
    label: "Hello, Python",
    code: `# Write Python here and press Run (or Ctrl+Enter).
# It runs in your browser, so nothing is sent to a server.

def greet(name: str) -> str:
    return f"Hello, {name}!"

for name in ["Asha", "Ravi", "Meera"]:
    print(greet(name))
`,
  },
  {
    id: "similarity", lang: "python",
    label: "Cosine similarity with numpy",
    code: `# How retrieval scores a match: cosine similarity between vectors.
import numpy as np

docs = {
    "refund policy": np.array([0.9, 0.1, 0.0]),
    "shipping times": np.array([0.1, 0.8, 0.2]),
    "return a product": np.array([0.8, 0.2, 0.1]),
}
query = np.array([0.85, 0.15, 0.05])  # "how do I get my money back?"

def cosine(a, b):
    return float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b)))

for title, vec in sorted(docs.items(), key=lambda kv: -cosine(query, kv[1])):
    print(f"{cosine(query, vec):.3f}  {title}")
`,
  },
  {
    id: "pandas", lang: "python",
    label: "Eval results with pandas",
    code: `# A tiny eval report: accuracy and latency per model.
import pandas as pd

runs = pd.DataFrame({
    "model": ["small", "small", "large", "large", "large"],
    "correct": [1, 0, 1, 1, 1],
    "latency_ms": [120, 140, 480, 510, 460],
})
report = runs.groupby("model").agg(accuracy=("correct", "mean"), p50_ms=("latency_ms", "median"))
print(report)
`,
  },
  {
    id: "chart", lang: "python",
    label: "A chart with matplotlib",
    code: `# Charts appear under the output.
import matplotlib.pyplot as plt

chunk_sizes = [128, 256, 512, 1024]
recall = [0.61, 0.72, 0.78, 0.74]

plt.plot(chunk_sizes, recall, marker="o")
plt.xlabel("Chunk size (tokens)")
plt.ylabel("Recall@5")
plt.title("Retrieval recall by chunk size")
`,
  },
  {
    id: "js-retry",
    lang: "javascript",
    label: "Retry with backoff (JavaScript)",
    code: `// A flaky model API: fails twice, then answers. Retry with a growing wait.
let calls = 0;
async function callModel(prompt) {
  calls += 1;
  if (calls < 3) throw new Error("429 Too Many Requests");
  return \`Answer to: \${prompt}\`;
}

async function withRetry(fn, tries = 4) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const waitMs = 100 * 2 ** (attempt - 1);
      console.log(\`Attempt \${attempt} failed (\${err.message}), waiting \${waitMs} ms\`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw new Error("Gave up");
}

console.log(await withRetry(() => callModel("What is RAG?")));
`,
  },
  {
    id: "js-chunks",
    lang: "javascript",
    label: "Chunking text (JavaScript)",
    code: `// Split a document into overlapping chunks of words, as a retriever would.
const doc = "Refunds are paid within seven days. Items must be unused. Shipping costs are not refunded. Contact support for help.";

function chunk(text, size = 8, overlap = 2) {
  const words = text.split(/\\s+/);
  const out = [];
  for (let i = 0; i < words.length; i += size - overlap) {
    out.push(words.slice(i, i + size).join(" "));
    if (i + size >= words.length) break;
  }
  return out;
}

console.table(chunk(doc).map((text, i) => ({ id: i, words: text.split(" ").length, text })));
`,
  },
  {
    id: "ts-tool",
    lang: "typescript",
    label: "Checking a tool call (TypeScript)",
    code: `// A model asked to call a tool. Check the arguments before running it.
type ToolCall = { name: "get_order"; args: { orderId: string; includeItems?: boolean } };

function parseCall(raw: string): ToolCall | string {
  const data = JSON.parse(raw);
  if (data.name !== "get_order") return \`Unknown tool: \${data.name}\`;
  if (typeof data.args?.orderId !== "string" || !/^ORD-\\d{4}$/.test(data.args.orderId)) {
    return "orderId must look like ORD-1234";
  }
  return data as ToolCall;
}

const fromModel: string[] = [
  '{"name": "get_order", "args": {"orderId": "ORD-2041"}}',
  '{"name": "get_order", "args": {"orderId": 2041}}',
  '{"name": "delete_order", "args": {}}',
];

for (const raw of fromModel) {
  const result = parseCall(raw);
  console.log(typeof result === "string" ? \`Refused: \${result}\` : \`OK: fetch \${result.args.orderId}\`);
}
`,
  },
  {
    id: "sql-sales",
    lang: "sql",
    label: "Course sales report (SQL)",
    code: `-- SQLite in your browser. Tables stay until you press Stop.
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, learner TEXT, course TEXT, paid_inr INTEGER);
DELETE FROM orders;
INSERT INTO orders (learner, course, paid_inr) VALUES
  ('Asha', 'RAG', 49999), ('Ravi', 'RAG', 49999), ('Meera', 'Agents', 49999),
  ('Kabir', 'Intro', 0), ('Asha', 'Agents', 49999);

SELECT course, COUNT(*) AS learners, SUM(paid_inr) AS revenue_inr
FROM orders
GROUP BY course
ORDER BY revenue_inr DESC, course;
`,
  },
  {
    id: "sql-window",
    lang: "sql",
    label: "Running totals with a window (SQL)",
    code: `-- Daily model calls and a running total, with a window function.
CREATE TABLE IF NOT EXISTS calls (day TEXT, calls INTEGER);
DELETE FROM calls;
INSERT INTO calls VALUES ('2026-12-21', 120), ('2026-12-22', 340), ('2026-12-23', 280), ('2026-12-24', 410);

SELECT day, calls,
       SUM(calls) OVER (ORDER BY day) AS running_total,
       calls - LAG(calls) OVER (ORDER BY day) AS change
FROM calls;
`,
  },
  {
    id: "postgres-no-double-booking",
    lang: "postgres",
    label: "Refuse a double booking (PostgreSQL)",
    code: `-- Real PostgreSQL in your browser. Tables stay until you press Stop.
-- The last insert is refused: the room is taken on 12 September.
CREATE EXTENSION IF NOT EXISTS btree_gist;
DROP TABLE IF EXISTS bookings;
CREATE TABLE bookings (
  room_id int,
  guest   text,
  stay    daterange,
  EXCLUDE USING gist (room_id WITH =, stay WITH &&)
);
INSERT INTO bookings VALUES (7, 'Asha', '[2027-09-10,2027-09-13)');
INSERT INTO bookings VALUES (7, 'Tomba', '[2027-09-13,2027-09-15)');
INSERT INTO bookings VALUES (7, 'Devika', '[2027-09-12,2027-09-14)');

SELECT guest, stay FROM bookings ORDER BY stay;
`,
  },
  {
    id: "postgres-vector-search",
    lang: "postgres",
    label: "Nearest vectors with pgvector (PostgreSQL)",
    code: `-- Search by meaning: the closest vectors first. Real ones have hundreds of numbers.
CREATE EXTENSION IF NOT EXISTS vector;
DROP TABLE IF EXISTS places;
CREATE TABLE places (name text, about vector(3));   -- water, hills, quiet
INSERT INTO places VALUES
  ('Lake cottage', '[0.9, 0.1, 0.8]'),
  ('Tea garden house', '[0.1, 0.9, 0.7]'),
  ('Town flat', '[0.2, 0.1, 0.1]');

SELECT name, round((about <=> '[1, 0, 1]')::numeric, 3) AS cosine_distance
FROM places
ORDER BY about <=> '[1, 0, 1]';
`,
  },
] as const;
