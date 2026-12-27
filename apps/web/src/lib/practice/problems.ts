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
  deepml: { name: "Deep-ML", host: "www.deep-ml.com" },
  kaggle: { name: "Kaggle", host: "www.kaggle.com" },
} as const;
export type SiteId = keyof typeof SITES;

export const LEVELS = { 1: "Start here", 2: "Step up", 3: "Stretch" } as const;
export type Level = keyof typeof LEVELS;

/** The modules on the page, in reading order: what each is for in AI work, and the courses it helps with (course slugs). */
export const TOPICS = {
  python: { name: "Python basics", why: "Lists, dictionaries and counting, the daily tools of every notebook and script.", courses: ["intro-to-llm-engineering", "data-science", "machine-learning"] },
  functions: { name: "Functions, classes and errors", why: "Tools, clients and pipelines are functions and classes that fail cleanly.", courses: ["intro-to-llm-engineering", "agentic-system-design", "forward-deployed-ai-engineer"] },
  text: { name: "Working with text", why: "Cleaning, splitting and comparing text comes before every prompt, chunk and eval.", courses: ["intro-to-llm-engineering", "shipping-rag-to-production", "forward-deployed-ai-engineer"] },
  regex: { name: "Regular expressions", why: "Pulling phone numbers, codes and emails out of messy text, and checking what a model returns.", courses: ["shipping-rag-to-production", "forward-deployed-ai-engineer", "data-science"] },
  files: { name: "Dates, files and APIs", why: "Customer data arrives as dates, logs, XML and web requests.", courses: ["forward-deployed-ai-engineer", "agentic-system-design", "data-science"] },
  numpy: { name: "NumPy", why: "Arrays, shapes and axis maths, the base of pandas, scikit-learn and PyTorch.", courses: ["data-science", "machine-learning"] },
  pandas: { name: "pandas: tables and cleaning", why: "Picking rows and columns, and fixing gaps, repeats and types. On LeetCode, choose Pandas as the language.", courses: ["data-science", "machine-learning", "forward-deployed-ai-engineer"] },
  tables: { name: "pandas: group, join and reshape", why: "Most reports are a group, a join and a pivot. On LeetCode, choose Pandas as the language.", courses: ["data-science", "forward-deployed-ai-engineer"] },
  sql: { name: "SQL", why: "Most business questions start in a database.", courses: ["data-science", "forward-deployed-ai-engineer"] },
  charts: { name: "Charts with Seaborn", why: "Choosing a chart and drawing it. Each one is a short free lesson that comes with its own exercise notebook.", courses: ["data-science"] },
  stats: { name: "Statistics", why: "Averages, spread, correlation and regression lines, by hand.", courses: ["data-science", "machine-learning"] },
  probability: { name: "Probability", why: "How likely is it, and how sure can you be from a sample.", courses: ["data-science", "machine-learning"] },
  experiments: { name: "A/B tests", why: "Telling a real change from luck before anyone acts on it.", courses: ["data-science"] },
  forecasting: { name: "Time series and forecasting", why: "Trend, season and honest baselines for next month's numbers.", courses: ["data-science"] },
  matrices: { name: "Matrices and linear algebra", why: "Embeddings, regression and neural networks are matrix maths underneath.", courses: ["machine-learning"] },
  models: { name: "Machine learning from scratch", why: "Writing a model once by hand shows what the library does for you.", courses: ["machine-learning", "data-science"] },
  scoring: { name: "Checking a model", why: "Precision, recall, cross-validation and leaks: is the model good, or does it only look good?", courses: ["machine-learning", "data-science"] },
  neural: { name: "Neural networks", why: "Neurons, activations, loss and backpropagation, one small piece at a time.", courses: ["machine-learning"] },
  images: { name: "Images and object detection", why: "An image is a grid of numbers. Resize it, find edges and score boxes.", courses: [] },
  attention: { name: "Attention and language models", why: "Tokens, attention and sampling, the parts inside every LLM.", courses: ["intro-to-llm-engineering", "agentic-system-design", "machine-learning"] },
  retrieval: { name: "Retrieval and ranking", why: "Scoring, reranking and measuring what a RAG system finds.", courses: ["shipping-rag-to-production", "forward-deployed-ai-engineer", "machine-learning"] },
  search: { name: "Search and top results", why: "Finding the best few of many is what a retriever does.", courses: ["shipping-rag-to-production", "machine-learning"] },
  graphs: { name: "Graphs and order of steps", why: "Agent plans, tool dependencies and pipelines are graphs.", courses: ["agentic-system-design", "forward-deployed-ai-engineer"] },
  async: { name: "Async, timeouts and caching", why: "Calling models and tools means waiting, time limits and not paying twice.", courses: ["agentic-system-design", "shipping-rag-to-production", "forward-deployed-ai-engineer"] },
} as const satisfies Record<string, { name: string; why: string; courses: readonly string[] }>;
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
  deepml: (k) => `https://www.deep-ml.com/problems/${k}`,
  kaggle: (k) => `https://www.kaggle.com/code/${k}`,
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

  p("hackerrank", "map-and-lambda-expression", "Map and Lambda Function", "functions", 1),
  p("hackerrank", "exceptions", "Exceptions", "functions", 1),
  p("hackerrank", "incorrect-regex", "Incorrect Regex", "functions", 1),
  p("hackerrank", "class-1-dealing-with-complex-numbers", "Classes: Dealing with Complex Numbers", "functions", 2),
  p("hackerrank", "class-2-find-the-torsional-angle", "Class 2 - Find the Torsional Angle", "functions", 2),
  p("hackerrank", "default-arguments", "Default Arguments", "functions", 2),
  p("hackerrank", "validate-list-of-email-address-with-filter", "Validating Email Addresses With a Filter", "functions", 2),
  p("hackerrank", "standardize-mobile-number-using-decorators", "Standardize Mobile Number Using Decorators", "functions", 2),
  p("hackerrank", "decorators-2-name-directory", "Decorators 2 - Name Directory", "functions", 2),
  p("exercism", "python/exercises/bank-account", "Bank Account", "functions", 2),

  p("codeforces", "71/A", "Way Too Long Words", "text", 1),
  p("leetcode", "valid-palindrome", "Valid Palindrome", "text", 1),
  p("leetcode", "longest-common-prefix", "Longest Common Prefix", "text", 1),
  p("hackerrank", "word-order", "Word Order", "text", 2),
  p("exercism", "python/exercises/word-count", "Word Count", "text", 2),
  p("leetcode", "group-anagrams", "Group Anagrams", "text", 2),
  p("codewars", "5277c8a221e209d3f6000b56", "Valid Braces", "text", 2),
  p("exercism", "python/exercises/markdown", "Markdown", "text", 2),
  p("leetcode", "edit-distance", "Edit Distance", "text", 3),

  p("hackerrank", "introduction-to-regex", "Detect Floating Point Number", "regex", 1),
  p("hackerrank", "re-split", "Re.split()", "regex", 1),
  p("hackerrank", "re-group-groups", "Group(), Groups() & Groupdict()", "regex", 1),
  p("hackerrank", "validating-the-phone-number", "Validating phone numbers", "regex", 1),
  p("hackerrank", "valid-pan-format", "Valid PAN format", "regex", 1),
  p("hackerrank", "re-findall-re-finditer", "Re.findall() & Re.finditer()", "regex", 2),
  p("hackerrank", "re-sub-regex-substitution", "Regex Substitution", "regex", 2),
  p("hackerrank", "validating-named-email-addresses", "Validating and Parsing Email Addresses", "regex", 2),
  p("hackerrank", "hex-color-code", "Hex Color Code", "regex", 2),
  p("leetcode", "regular-expression-matching", "Regular Expression Matching", "regex", 3),

  p("hackerrank", "calendar-module", "Calendar Module", "files", 1),
  p("exercism", "python/exercises/gigasecond", "Gigasecond", "files", 1),
  p("hackerrank", "xml-1-find-the-score", "XML 1 - Find the Score", "files", 1),
  p("hackerrank", "python-time-delta", "Time Delta", "files", 2),
  p("exercism", "python/exercises/meetup", "Meetup", "files", 2),
  p("hackerrank", "xml2-find-the-maximum-depth", "XML2 - Find the Maximum Depth", "files", 2),
  p("exercism", "python/exercises/grep", "Grep", "files", 2),
  p("exercism", "python/exercises/tree-building", "Tree Building", "files", 2),
  p("exercism", "python/exercises/rest-api", "REST API", "files", 3),

  p("hackerrank", "np-arrays", "Arrays", "numpy", 1),
  p("hackerrank", "np-shape-reshape", "Shape and Reshape", "numpy", 1),
  p("hackerrank", "np-zeros-and-ones", "Zeros and Ones", "numpy", 1),
  p("hackerrank", "np-concatenate", "Concatenate", "numpy", 1),
  p("hackerrank", "np-transpose-and-flatten", "Transpose and Flatten", "numpy", 1),
  p("hackerrank", "np-array-mathematics", "Array Mathematics", "numpy", 1),
  p("hackerrank", "np-mean-var-and-std", "Mean, Var, and Std", "numpy", 1),
  p("hackerrank", "np-sum-and-prod", "Sum and Prod", "numpy", 2),
  p("hackerrank", "np-min-and-max", "Min and Max", "numpy", 2),
  p("hackerrank", "np-dot-and-cross", "Dot and Cross", "numpy", 2),
  p("hackerrank", "np-inner-and-outer", "Inner and Outer", "numpy", 2),
  p("hackerrank", "np-polynomials", "Polynomials", "numpy", 2),
  p("hackerrank", "np-linear-algebra", "Linear Algebra", "numpy", 2),

  p("leetcode", "create-a-dataframe-from-list", "Create a DataFrame from List", "pandas", 1),
  p("leetcode", "select-data", "Select Data", "pandas", 1),
  p("leetcode", "create-a-new-column", "Create a New Column", "pandas", 1),
  p("leetcode", "drop-duplicate-rows", "Drop Duplicate Rows", "pandas", 1),
  p("leetcode", "drop-missing-data", "Drop Missing Data", "pandas", 1),
  p("leetcode", "fill-missing-data", "Fill Missing Data", "pandas", 1),
  p("leetcode", "change-data-type", "Change Data Type", "pandas", 1),
  p("leetcode", "method-chaining", "Method Chaining", "pandas", 2),
  p("leetcode", "fix-names-in-a-table", "Fix Names in a Table", "pandas", 2),
  p("deepml", "2325", "Clean a Text Column", "pandas", 2),
  p("deepml", "1131", "Clean a Messy Dataset: Dedup, Standardize, Impute", "pandas", 3),

  p("leetcode", "reshape-data-concatenate", "Reshape Data: Concatenate", "tables", 1),
  p("leetcode", "game-play-analysis-i", "Game Play Analysis I", "tables", 1),
  p("deepml", "1136", "Add a Per-Group Average Column with GroupBy Transform", "tables", 1),
  p("leetcode", "reshape-data-pivot", "Reshape Data: Pivot", "tables", 2),
  p("leetcode", "reshape-data-melt", "Reshape Data: Melt", "tables", 2),
  p("leetcode", "daily-leads-and-partners", "Daily Leads and Partners", "tables", 2),
  p("leetcode", "students-and-examinations", "Students and Examinations", "tables", 2),
  p("deepml", "2328", "Left Join and Find the Rows That Did Not Match", "tables", 2),
  p("deepml", "1132", "Reshape Data with pivot_table and melt", "tables", 2),
  p("deepml", "1552", "Rolling Average over a Daily Series with Missing Dates", "tables", 3),

  p("hackerrank", "revising-the-select-query", "Revising the Select Query I", "sql", 1),
  p("hackerrank", "weather-observation-station-5", "Weather Observation Station 5", "sql", 1),
  p("leetcode", "combine-two-tables", "Combine Two Tables", "sql", 1),
  p("leetcode", "rising-temperature", "Rising Temperature", "sql", 2),
  p("leetcode", "rank-scores", "Rank Scores", "sql", 2),
  p("leetcode", "department-highest-salary", "Department Highest Salary", "sql", 2),
  p("hackerrank", "occupations", "Occupations", "sql", 3),
  p("leetcode", "department-top-three-salaries", "Department Top Three Salaries", "sql", 3),

  p("kaggle", "alexisbcook/hello-seaborn", "Hello, Seaborn", "charts", 1),
  p("kaggle", "alexisbcook/line-charts", "Line Charts", "charts", 1),
  p("kaggle", "alexisbcook/bar-charts-and-heatmaps", "Bar Charts and Heatmaps", "charts", 1),
  p("kaggle", "alexisbcook/scatter-plots", "Scatter Plots", "charts", 2),
  p("kaggle", "alexisbcook/distributions", "Distributions", "charts", 2),
  p("kaggle", "alexisbcook/choosing-plot-types-and-custom-styles", "Choosing Plot Types and Custom Styles", "charts", 2),

  p("hackerrank", "s10-basic-statistics", "Mean, Median, and Mode", "stats", 1),
  p("hackerrank", "s10-weighted-mean", "Weighted Mean", "stats", 1),
  p("hackerrank", "s10-standard-deviation", "Standard Deviation", "stats", 1),
  p("hackerrank", "s10-pearson-correlation-coefficient", "Pearson Correlation Coefficient I", "stats", 2),
  p("hackerrank", "s10-least-square-regression-line", "Least Square Regression Line", "stats", 2),
  p("leetcode", "random-pick-with-weight", "Random Pick with Weight", "stats", 3),
  p("hackerrank", "s10-multiple-linear-regression", "Multiple Linear Regression", "stats", 3),

  p("hackerrank", "s10-binomial-distribution-1", "Binomial Distribution I", "probability", 1),
  p("hackerrank", "s10-geometric-distribution-1", "Geometric Distribution I", "probability", 1),
  p("hackerrank", "s10-poisson-distribution-1", "Poisson Distribution I", "probability", 1),
  p("hackerrank", "s10-normal-distribution-1", "Normal Distribution I", "probability", 2),
  p("hackerrank", "s10-normal-distribution-2", "Normal Distribution II", "probability", 2),
  p("deepml", "336", "Compute Posterior Probability using Bayes' Theorem", "probability", 2),
  p("hackerrank", "s10-the-central-limit-theorem-1", "The Central Limit Theorem I", "probability", 2),
  p("hackerrank", "s10-the-central-limit-theorem-3", "The Central Limit Theorem III", "probability", 2),
  p("deepml", "182", "Central Limit Theorem Simulation", "probability", 3),

  p("deepml", "1455", "Sample Ratio Mismatch: A Chi-Square Check on Assignment Counts", "experiments", 1),
  p("deepml", "1426", "Permutation Test for a Difference in Means", "experiments", 1),
  p("deepml", "212", "Confidence Interval for Population Mean", "experiments", 2),
  p("deepml", "296", "Calculate Statistical Power for Experiment Design", "experiments", 2),
  p("deepml", "1731", "Simpson's Paradox: Stratified vs Aggregate Rates", "experiments", 2),
  p("deepml", "211", "Two-Sample T-Test Implementation", "experiments", 3),
  p("deepml", "1457", "Bayesian A/B Testing: Probability of Being Best and Expected Loss", "experiments", 3),

  p("deepml", "1382", "Naive and Seasonal-Naive Forecast Baselines", "forecasting", 1),
  p("deepml", "2337", "Simple Exponential Smoothing", "forecasting", 1),
  p("deepml", "2210", "Forecast Error Metrics: MAPE, sMAPE and MASE", "forecasting", 2),
  p("deepml", "1353", "Differencing and a Rolling-Statistics Stationarity Check", "forecasting", 2),
  p("deepml", "2206", "Lag and Rolling-Window Features, Without Look-Ahead", "forecasting", 2),
  p("deepml", "2339", "Flag Unusual Points in a Seasonal Series", "forecasting", 2),
  p("deepml", "2209", "Classical Decomposition: Trend, Season and Residuals", "forecasting", 3),
  p("deepml", "2338", "Holt-Winters Additive Forecast", "forecasting", 3),

  p("deepml", "1", "Matrix-Vector Dot Product", "matrices", 1),
  p("deepml", "2", "Transpose of a Matrix", "matrices", 1),
  p("deepml", "4", "Calculate Mean by Row or Column", "matrices", 1),
  p("deepml", "5", "Scalar Multiplication of a Matrix", "matrices", 1),
  p("deepml", "8", "Calculate 2x2 Matrix Inverse", "matrices", 1),
  p("deepml", "9", "Matrix times Matrix", "matrices", 2),
  p("deepml", "6", "Calculate Eigenvalues of a Matrix", "matrices", 2),
  p("deepml", "12", "Singular Value Decomposition (SVD) of 2x2 Matrix", "matrices", 3),

  p("deepml", "16", "Feature Scaling Implementation", "models", 1),
  p("deepml", "34", "One-Hot Encoding of Nominal Values", "models", 1),
  p("deepml", "14", "Linear Regression Using Normal Equation", "models", 1),
  p("deepml", "15", "Linear Regression Using Gradient Descent", "models", 1),
  p("deepml", "64", "Implement Gini Impurity Calculation for a Set of Classes", "models", 1),
  p("deepml", "173", "Implement K-Nearest Neighbors", "models", 2),
  p("deepml", "17", "K-Means Clustering", "models", 2),
  p("deepml", "19", "Principal Component Analysis (PCA) Implementation", "models", 2),
  p("deepml", "344", "Implement Gradient Boosting Regressor Step", "models", 2),
  p("deepml", "106", "Train Logistic Regression with Gradient Descent", "models", 3),
  p("deepml", "20", "Decision Tree Learning", "models", 3),

  p("deepml", "75", "Generate a Confusion Matrix for Binary Classification", "scoring", 1),
  p("deepml", "46", "Implement Precision Metric", "scoring", 1),
  p("deepml", "52", "Implement Recall Metric in Binary Classification", "scoring", 1),
  p("deepml", "91", "Calculate F1 Score from Predicted and True Labels", "scoring", 1),
  p("deepml", "71", "Calculate Root Mean Square Error (RMSE)", "scoring", 1),
  p("deepml", "69", "Calculate R-squared for Regression Analysis", "scoring", 1),
  p("deepml", "86", "Detect Overfitting or Underfitting", "scoring", 1),
  p("deepml", "18", "Implement K-Fold Cross-Validation", "scoring", 2),
  p("deepml", "277", "Calculate AUC (Area Under ROC Curve)", "scoring", 2),
  p("deepml", "1359", "Detect Target Leakage in a Feature Matrix", "scoring", 2),

  p("deepml", "24", "Single Neuron", "neural", 1),
  p("deepml", "22", "Sigmoid Activation Function Understanding", "neural", 1),
  p("deepml", "42", "Implement ReLU Activation Function", "neural", 1),
  p("deepml", "23", "Softmax Activation Function Implementation", "neural", 1),
  p("deepml", "134", "Compute Multi-class Cross-Entropy Loss", "neural", 1),
  p("deepml", "135", "Implement Early Stopping Based on Validation Loss", "neural", 1),
  p("deepml", "25", "Single Neuron with Backpropagation", "neural", 2),
  p("deepml", "1076", "Backpropagation Gradients for a Dense Layer", "neural", 2),
  p("deepml", "151", "Dropout Layer", "neural", 2),
  p("deepml", "49", "Implement Adam Optimization Algorithm", "neural", 2),

  p("deepml", "70", "Calculate Image Brightness", "images", 1),
  p("deepml", "237", "Convert RGB Image to Grayscale", "images", 1),
  p("deepml", "238", "Flip an Image Horizontally or Vertically", "images", 1),
  p("deepml", "239", "Apply Zero Padding to an Image", "images", 1),
  p("leetcode", "image-smoother", "Image Smoother", "images", 1),
  p("leetcode", "flood-fill", "Flood Fill", "images", 1),
  p("leetcode", "rotate-image", "Rotate Image", "images", 2),
  p("deepml", "240", "Bilinear Image Resizing", "images", 2),
  p("deepml", "241", "Sobel Edge Detection", "images", 2),
  p("deepml", "41", "Simple Convolutional 2D Layer", "images", 2),
  p("deepml", "242", "Non-Maximum Suppression for Object Detection", "images", 3),
  p("deepml", "1395", "IoU and Mean Average Precision for Object Detection", "images", 3),

  p("deepml", "129", "Calculate Unigram Probability from Corpus", "attention", 1),
  p("deepml", "380", "Byte Pair Encoding (BPE) Tokenizer", "attention", 2),
  p("deepml", "53", "Implement Self-Attention Mechanism", "attention", 2),
  p("deepml", "107", "Implement Masked Self-Attention", "attention", 2),
  p("deepml", "109", "Implement Layer Normalization for Sequence Data", "attention", 2),
  p("deepml", "383", "Top-p (Nucleus) Sampling", "attention", 2),
  p("deepml", "85", "Positional Encoding Calculator", "attention", 3),
  p("deepml", "94", "Implement Multi-Head Attention", "attention", 3),

  p("deepml", "76", "Calculate Cosine Similarity Between Vectors", "retrieval", 1),
  p("deepml", "60", "Implement TF-IDF", "retrieval", 2),
  p("deepml", "90", "BM25 Ranking", "retrieval", 2),
  p("deepml", "1408", "Ranking Metrics: NDCG@k, MRR and MAP@k", "retrieval", 2),
  p("deepml", "152", "Implementing ROUGE Score", "retrieval", 2),
  p("deepml", "1550", "Cross-Encoder Reranking: The Retrieve-Then-Rerank Cascade", "retrieval", 3),
  p("deepml", "1608", "Diversity Re-Ranking: Maximal Marginal Relevance", "retrieval", 3),
  p("deepml", "1606", "Approximate Nearest-Neighbour Search (IVF-PQ)", "retrieval", 3),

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
