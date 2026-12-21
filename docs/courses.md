# Course catalog

_Last updated 2026-12-21._

All course content (courses, modules, lessons, lesson text, quizzes) lives in [`supabase/seed.sql`](../supabase/seed.sql)
with fixed IDs and upserts, so the file can be re-run without touching learner progress. Instructors can also edit
courses in the app (Instructor > Courses); edits made there are overwritten for these seeded rows if the seed is
re-run, so treat the seed as the source of truth for these three courses.

| Course | Slug | Price | Status | Modules / lessons | Path |
|---|---|---|---|---|---|
| Intro to LLM Engineering | `intro-to-llm-engineering` | Free | Published | 4 / 13 | Applied LLM Engineering (1) |
| Shipping RAG to Production | `shipping-rag-to-production` | ₹1,50,000 + 18% GST | Published | 6 / 20 | Applied LLM Engineering (2) |
| Agentic System Design | `agentic-system-design` | ₹1,50,000 + 18% GST | **Draft** | 6 / 19 | Not in a path yet |

## Shipping RAG to Production (expanded 2026-12-21)

Modules 1 and 2 are unchanged. Modules 3 to 6 were added on 2026-12-21 (Rishi's ask: "add few more models").

1. **Better retrieval**: why toy RAG fails (preview), attention refresher (video, preview), lab: hybrid BM25 + pgvector search.
2. **Quality in production**: reranking within a latency budget, checkpoint quiz.
3. **Choosing your models** (new): embedding models (hosted vs open multilingual vs small English; languages, input
   length, dimensions, prefixes, licence, re-embed cost, pgvector dimension limits); lab: benchmark three embedding
   models on your own data (recall@5, MRR, latency, storage, Hinglish split); rerankers (cross-encoders, late
   interaction, LLM rerankers); generator models (hosted frontier vs open weights, faithfulness, refusal, citations,
   routing); checkpoint.
4. **Advanced retrieval patterns** (new): query rewriting, HyDE and multi-query; contextual chunk headers and
   parent-child retrieval; multi-hop and agentic RAG; checkpoint.
5. **Evals and observability** (new): lab: RAG eval harness (recall@k, MRR, faithfulness judge, correct refusal, CI
   gate); tracing, dashboards and online feedback; checkpoint.
6. **Cost, latency and the capstone** (new): cost and latency playbook (less context, prompt and answer caching,
   routing, halfvec, Matryoshka, binary quantisation, HNSW tuning); capstone: ship a production RAG service with a
   design doc; final assessment (8 questions).

Model names in lessons are given as families with a note to check current versions, because they change every few
months. Review modules 3 and 6 about every quarter.

## Agentic System Design (new, draft)

Level advanced. Price ₹1,50,000 + GST (Rishi, 2026-12-21). Seeded as **draft**, so learners cannot see it until it is
published. Its seed insert never changes `status` or `published_at`, so publishing it in the app sticks even if the
seed is re-run.

1. **Agents: what and when**: what makes a system agentic (preview); workflow patterns to try first (prompt chaining,
   routing, parallelisation, orchestrator-workers, evaluator-optimiser) (preview); checkpoint.
2. **Tools and the agent loop**: the loop and stop conditions; designing tools and MCP; lab: tool-using agent from
   scratch with no framework; checkpoint.
3. **Context, memory and state**: context engineering (compaction, scratchpads, just-in-time retrieval, sub-agent
   isolation); memory and durable state (checkpoints, idempotent tools); checkpoint.
4. **Multi-agent architectures**: topologies, when multi-agent pays and what it costs; lab: orchestrator with parallel
   research workers; checkpoint.
5. **Guardrails and evaluation**: prompt injection, least privilege, human approval, audit; evaluating agents on
   outcome, trajectory and cost (pass^k); checkpoint.
6. **Production and the capstone**: observability, cost and latency; capstone: design review of your own agentic
   system; final assessment (8 questions).

### To publish it
1. Apply the seed to the database (see below).
2. Review the lessons in Instructor > Courses > Agentic System Design.
3. Press **Publish** there (admins and the course owner can).
4. Optional: add it to a learning path. That needs a new `learning_path_courses` row in the seed; it was left out on
   purpose until the course is published.

## Final exams (drafted 2026-12-22)

On Rishi's ask ("Draft the exams") each course has one final exam, saved as a **draft** at the end of
`supabase/seed.sql` and loaded into `ai-academy-prod`:

| Course | Exam | Bank | Per attempt | Time | Pass | Attempts |
|---|---|---|---|---|---|---|
| Intro to LLM Engineering | Final exam: Intro to LLM Engineering | 20 | 15 | 30 min | 70% | 3 |
| Shipping RAG to Production | Final exam: Shipping RAG to Production | 20 | 15 | 30 min | 70% | 3 |
| Agentic System Design | Final exam: Agentic System Design | 20 | 15 | 30 min | 70% | 3 |

The questions are new scenario questions, not copies of the lesson quizzes; explanations show after submitting.
Learners see an exam only after an editor publishes it (Instructor > course > Exams). Once published, the course's
certificate needs it passed (`require_exams_passed`, on by default). Questions can be edited until the first
attempt; after that the database refuses changes so scores keep matching.

## Applying content changes to a database

The seed is not run by `db-migrate-dev`; migrations are. To load new content into a hosted project, paste
`supabase/seed.sql` into the Supabase SQL editor for that project, or run
`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/seed.sql`. Locally, `npx supabase db reset` does it.
Do this only with the owner's go-ahead for that database.
