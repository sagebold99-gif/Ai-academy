/**
 * The practice list on /practice (docs/coding-practice.md): problems on outside sites, picked for our courses. Names
 * and links only. We never copy a problem's text, tests or solution: most of these sites forbid it, and Codeforces
 * forbids it outright on a site that marks code. Client-safe and pure, tested in tests/practice.test.ts.
 */
export const SITES = {
  hackerrank: { name: "HackerRank", host: "www.hackerrank.com" },
  leetcode: { name: "LeetCode", host: "leetcode.com" },
  codeforces: { name: "Codeforces", host: "codeforces.com" },
  codewars: { name: "Codewars", host: "www.codewars.com" },
  codechef: { name: "CodeChef", host: "www.codechef.com" },
  exercism: { name: "Exercism", host: "exercism.org" },
} as const;
export type SiteId = keyof typeof SITES;

export const LEVELS = { 1: "Start here", 2: "Step up", 3: "Stretch" } as const;
export type Level = keyof typeof LEVELS;

/** What each topic is for in AI work, and the courses it helps with (course slugs). */
export const TOPICS = {
  python: { name: "Python basics", why: "Lists, dictionaries and counting, the daily tools of every notebook and script.", courses: ["intro-to-llm-engineering", "data-science", "machine-learning"] },
  text: { name: "Working with text", why: "Cleaning, splitting and comparing text comes before every prompt, chunk and eval.", courses: ["intro-to-llm-engineering", "shipping-rag-to-production", "forward-deployed-ai-engineer"] },
  search: { name: "Search and top results", why: "Finding the best few of many is what a retriever does.", courses: ["shipping-rag-to-production", "machine-learning"] },
  graphs: { name: "Graphs and order of steps", why: "Agent plans, tool dependencies and pipelines are graphs.", courses: ["agentic-system-design", "forward-deployed-ai-engineer"] },
  async: { name: "Async, timeouts and caching", why: "Calling models and tools means waiting, time limits and not paying twice.", courses: ["agentic-system-design", "shipping-rag-to-production", "forward-deployed-ai-engineer"] },
  sql: { name: "SQL", why: "Most business questions start in a database.", courses: ["data-science", "forward-deployed-ai-engineer"] },
  stats: { name: "Statistics and NumPy", why: "Averages, spread and correlation, by hand and then with arrays.", courses: ["data-science", "machine-learning"] },
} as const;
export type TopicId = keyof typeof TOPICS;

export const COURSES: Record<string, string> = {
  "intro-to-llm-engineering": "Intro to LLM Engineering",
  "shipping-rag-to-production": "Shipping RAG to Production",
  "agentic-system-design": "Agentic System Design",
  "forward-deployed-ai-engineer": "Forward Deployed AI Engineer",
  "data-science": "Data Science",
  "machine-learning": "Machine Learning",
};

export type Problem = { id: string; site: SiteId; title: string; url: string; topic: TopicId; level: Level };

const URLS: Record<SiteId, (key: string) => string> = {
  hackerrank: (k) => `https://www.hackerrank.com/challenges/${k}/problem`,
  leetcode: (k) => `https://leetcode.com/problems/${k}/`,
  codeforces: (k) => `https://codeforces.com/problemset/problem/${k}`,
  codewars: (k) => `https://www.codewars.com/kata/${k}`,
  codechef: (k) => `https://www.codechef.com/practice/course/python/${k}`,
  exercism: (k) => `https://exercism.org/tracks/${k}`,
};

const p = (site: SiteId, key: string, title: string, topic: TopicId, level: Level): Problem => ({ id: `${site}:${key}`, site, title, url: URLS[site](key), topic, level });

export const PROBLEMS: readonly Problem[] = [
  p("codechef", "PPY05/problems/FLOW001", "Add Two Numbers", "python", 1),
  p("hackerrank", "finding-the-percentage", "Finding the percentage", "python", 1),
  p("hackerrank", "nested-list", "Nested Lists", "python", 1),
  p("codeforces", "4/A", "Watermelon", "python", 1),
  p("codeforces", "158/A", "Next Round", "python", 1),
  p("leetcode", "two-sum", "Two Sum", "python", 1),
  p("leetcode", "contains-duplicate", "Contains Duplicate", "python", 1),
  p("hackerrank", "collections-counter", "collections.Counter()", "python", 2),
  p("codewars", "54da5a58ea159efa38000836", "Find the odd int", "python", 2),
  p("codewars", "523f5d21c841566fde000009", "Array.diff", "python", 2),

  p("codeforces", "71/A", "Way Too Long Words", "text", 1),
  p("leetcode", "valid-palindrome", "Valid Palindrome", "text", 1),
  p("leetcode", "longest-common-prefix", "Longest Common Prefix", "text", 1),
  p("hackerrank", "word-order", "Word Order", "text", 2),
  p("exercism", "python/exercises/word-count", "Word Count", "text", 2),
  p("leetcode", "group-anagrams", "Group Anagrams", "text", 2),
  p("codewars", "5277c8a221e209d3f6000b56", "Valid Braces", "text", 2),
  p("exercism", "python/exercises/markdown", "Markdown", "text", 2),
  p("leetcode", "edit-distance", "Edit Distance", "text", 3),

  p("exercism", "python/exercises/binary-search", "Binary Search", "search", 1),
  p("leetcode", "binary-search", "Binary Search", "search", 1),
  p("leetcode", "top-k-frequent-elements", "Top K Frequent Elements", "search", 2),
  p("leetcode", "k-closest-points-to-origin", "K Closest Points to Origin", "search", 2),
  p("leetcode", "kth-largest-element-in-an-array", "Kth Largest Element in an Array", "search", 2),
  p("leetcode", "implement-trie-prefix-tree", "Implement Trie (Prefix Tree)", "search", 2),
  p("leetcode", "merge-k-sorted-lists", "Merge k Sorted Lists", "search", 3),
  p("leetcode", "find-median-from-data-stream", "Find Median from Data Stream", "search", 3),

  p("codewars", "550f22f4d758534c1100025a", "Directions Reduction", "graphs", 1),
  p("leetcode", "number-of-islands", "Number of Islands", "graphs", 2),
  p("leetcode", "course-schedule", "Course Schedule", "graphs", 2),
  p("leetcode", "course-schedule-ii", "Course Schedule II", "graphs", 2),
  p("leetcode", "network-delay-time", "Network Delay Time", "graphs", 2),
  p("leetcode", "task-scheduler", "Task Scheduler", "graphs", 3),
  p("leetcode", "word-ladder", "Word Ladder", "graphs", 3),

  p("leetcode", "sleep", "Sleep", "async", 1),
  p("exercism", "javascript/exercises/promises", "Promises", "async", 2),
  p("leetcode", "promise-time-limit", "Promise Time Limit", "async", 2),
  p("leetcode", "debounce", "Debounce", "async", 2),
  p("leetcode", "cache-with-time-limit", "Cache With Time Limit", "async", 2),
  p("leetcode", "execute-asynchronous-functions-in-parallel", "Execute Asynchronous Functions in Parallel", "async", 2),
  p("leetcode", "event-emitter", "Event Emitter", "async", 2),
  p("leetcode", "lru-cache", "LRU Cache", "async", 3),

  p("hackerrank", "revising-the-select-query", "Revising the Select Query I", "sql", 1),
  p("hackerrank", "weather-observation-station-5", "Weather Observation Station 5", "sql", 1),
  p("leetcode", "combine-two-tables", "Combine Two Tables", "sql", 1),
  p("leetcode", "rising-temperature", "Rising Temperature", "sql", 2),
  p("leetcode", "rank-scores", "Rank Scores", "sql", 2),
  p("leetcode", "department-highest-salary", "Department Highest Salary", "sql", 2),
  p("hackerrank", "occupations", "Occupations", "sql", 3),
  p("leetcode", "department-top-three-salaries", "Department Top Three Salaries", "sql", 3),

  p("hackerrank", "s10-basic-statistics", "Mean, Median, and Mode", "stats", 1),
  p("hackerrank", "s10-weighted-mean", "Weighted Mean", "stats", 1),
  p("hackerrank", "s10-standard-deviation", "Standard Deviation", "stats", 1),
  p("hackerrank", "np-mean-var-and-std", "Mean, Var, and Std", "stats", 1),
  p("hackerrank", "np-dot-and-cross", "Dot and Cross", "stats", 2),
  p("hackerrank", "s10-pearson-correlation-coefficient", "Pearson Correlation Coefficient I", "stats", 2),
  p("hackerrank", "s10-least-square-regression-line", "Least Square Regression Line", "stats", 2),
  p("leetcode", "random-pick-with-weight", "Random Pick with Weight", "stats", 3),
  p("hackerrank", "s10-multiple-linear-regression", "Multiple Linear Regression", "stats", 3),
];

const IDS = new Set(PROBLEMS.map((x) => x.id));
export const isProblem = (id: string): boolean => IDS.has(id);

export type Filter = { course: string; topic: string; level: string; site: string };
export const NO_FILTER: Filter = { course: "", topic: "", level: "", site: "" };

/** Problems that match every chosen filter; an empty value means "any". Order stays as listed: easier first in a topic. */
export function filterProblems(f: Filter, list: readonly Problem[] = PROBLEMS): Problem[] {
  return list.filter((x) =>
    (!f.course || (TOPICS[x.topic].courses as readonly string[]).includes(f.course)) &&
    (!f.topic || x.topic === f.topic) && (!f.level || String(x.level) === f.level) && (!f.site || x.site === f.site));
}

/** Where a username leads on the site itself. */
export const PROFILE_URL = {
  codeforces: (u: string) => `https://codeforces.com/profile/${encodeURIComponent(u)}`,
  codewars: (u: string) => `https://www.codewars.com/users/${encodeURIComponent(u)}`,
  hackerrank: (u: string) => `https://www.hackerrank.com/profile/${encodeURIComponent(u)}`,
  leetcode: (u: string) => `https://leetcode.com/u/${encodeURIComponent(u)}/`,
} as const;
