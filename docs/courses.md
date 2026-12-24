# Course catalog

_Last updated 2026-12-21._

All course content (courses, modules, lessons, lesson text, quizzes) lives in [`supabase/seed.sql`](../supabase/seed.sql)
with fixed IDs and upserts, so the file can be re-run without touching learner progress. Instructors can also edit
courses in the app (Instructor > Courses); edits made there are overwritten for these seeded rows if the seed is
re-run, so treat the seed as the source of truth for these four courses.

Lessons can hold scenarios, writing practice, calculators and checklists: [interactive-lessons.md](interactive-lessons.md).

| Course | Slug | Price | Status | Modules / lessons | Path |
|---|---|---|---|---|---|
| Intro to LLM Engineering | `intro-to-llm-engineering` | Free | Published | 4 / 13 | Applied LLM Engineering (1) |
| Shipping RAG to Production | `shipping-rag-to-production` | ₹49,999 + 18% GST | Published | 6 / 20 | Applied LLM Engineering (2) |
| Agentic System Design | `agentic-system-design` | ₹49,999 + 18% GST | **Draft** | 6 / 19 | Not in a path yet |
| AI Systems Architecture | `ai-systems-architecture` | ₹1,50,000 + 18% GST | **Draft** | 6 / 21 | Not in a path yet |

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

Level advanced. Price ₹49,999 + GST (Rishi, 2026-12-25; was ₹1,50,000). Seeded as **draft**, so learners cannot see it until it is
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

## AI Systems Architecture (new, draft)

For AI architects (Rishi's ask, 2026-12-21: a new course "for AI architects"). Level advanced, accent `sky`.
Price ₹1,50,000 + GST (Rishi, 2026-12-22). Seeded as **draft**, with the
same rule as Agentic System Design: the seed never changes `status` or `published_at`, so publishing in the app sticks.

Where it fits: the RAG and Agentic courses go deep on one kind of system; this one covers the whole estate an
architect owns (models and hosting, a shared LLM gateway, data and permissions, integration, SLOs, cost, security,
governance and regulation, evals as a release gate, ADRs and design reviews).

1. **The AI architect's job**: what an AI architect does (preview); a six-layer reference architecture for production
   AI (preview); checkpoint.
2. **Models and the platform layer**: choosing models and hosting with a decision framework; the LLM gateway
   (routing, fallbacks, keys, budgets, caching, logging, policy); lab: a minimal LLM gateway with fallbacks and
   per-team budgets; checkpoint.
3. **Data, knowledge and integration**: knowledge sources, permissions-aware retrieval, freshness, lineage and
   deletion; integration patterns (sync, async, batch, event-driven, tools and MCP) and AI integration contracts;
   checkpoint.
4. **Reliability, cost and capacity**: SLOs for non-deterministic systems and the degradation ladder; cost per task,
   cost levers and the self-hosting break-even; lab: cost and capacity model for a real workload; checkpoint.
5. **Security, governance and compliance**: threat modelling with the OWASP Top 10 for LLM applications (2025) and
   the lethal trifecta; governance as architecture (NIST AI RMF, ISO/IEC 42001, EU AI Act, India's DPDP Act and
   Rules); checkpoint.
6. **Evals, decisions and the capstone**: evals as release gates, canaries and model-upgrade runbooks; ADRs and AI
   design reviews; capstone: full architecture design review of a real system (design doc, five ADRs, working gateway
   slice, 20 eval cases in CI); final assessment (8 questions).

Facts that date quickly, checked 2026-12-21: EU AI Act high-risk dates after the Digital Omnibus (Annex III uses
from 2 December 2027, Annex I product uses from 2 August 2028); DPDP Rules notified 14 November 2025 and phased in
over 12 to 18 months. Review module 5 every quarter, and module 2 when model prices or names change.

To publish it, follow the same steps as Agentic System Design above (apply the seed, review in Instructor > Courses,
press **Publish**, optionally add a learning path row).

## Final exams (drafted 2026-12-22)

On Rishi's ask ("Draft the exams") each of the first three courses has one final exam, saved as a **draft** at the end of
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

*AI Systems Architecture* (added after the exams were drafted) has no final exam yet; its lessons end with an
8-question final assessment quiz.

## Applying content changes to a database

The seed is not run by `db-migrate-dev`; migrations are. To load new content into a hosted project, paste
`supabase/seed.sql` into the Supabase SQL editor for that project, or run
`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/seed.sql`. Locally, `npx supabase db reset` does it.
Do this only with the owner's go-ahead for that database.
