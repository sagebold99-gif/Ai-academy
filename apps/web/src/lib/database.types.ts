// Thin facade over the generated types so app code imports stable names.
// Regenerate with: supabase gen types typescript --local > apps/web/src/lib/database.generated.ts
import type { Database as Generated, Tables, Enums } from "./database.generated";
import type { BrandFactKind, BrandPlatform, BrandPostKind } from "@academy/shared/brand";
import type { Department, HandOver, InboxKind, Squad, TaskState } from "@academy/shared/agents";

export type Database = Omit<Generated, "public"> & {
  public: Omit<Generated["public"], "Functions"> & { Functions: Generated["public"]["Functions"] & ContentFunctions & OpsFunctions & LearnFunctions & RuntimeFunctions & TrustFunctions & SupportFunctions & TierFunctions & CareerFunctions & ShareFunctions & PracticeFunctions & CodingTestFunctions };
};
export type Json = import("./database.generated").Json;
export type { AppRole } from "@academy/shared/roles";
export type Profile = Tables<"profiles">;
export type AuditEntry = Tables<"audit_log">;

export type LearningPath = Tables<"learning_paths">;
export type Course = Tables<"courses">;
export type CourseModule = Tables<"course_modules">;
export type Lesson = Tables<"lessons">;
export type LessonKind = Enums<"lesson_kind">;
export type CourseLevel = Enums<"course_level">;
export type ContentStatus = Enums<"content_status">;
export type LessonContent = Tables<"lesson_content">;
export type Enrollment = Tables<"enrollments">;
export type LessonProgress = Tables<"lesson_progress">;
/** Client-visible columns only: the answer key is not granted to `authenticated`. */
export type QuizQuestion = Pick<Tables<"quiz_questions">, "id" | "lesson_id" | "position" | "prompt" | "multi"> & {
  options: { id: string; text: string }[];
};

/**
 * Track C (content engine) admin functions, typed by hand on top of the generated types because
 * database.generated.ts was made before these migrations. Drop an entry once `supabase gen types` lists it.
 */
type ContentFunctions = {
  // Track C (content engine), migration 20261218090000_content_c1_news.sql
  content_admin_stories: { Args: { _status?: ContentStoryStatus; _limit?: number }; Returns: ContentStory[] };
  // Migration 20270113000000: write-ups on the news page, and taking one off.
  content_admin_on_site: { Args: { _limit?: number }; Returns: OnSiteStory[] };
  content_admin_take_off_site: { Args: { _story: string }; Returns: undefined };
  content_admin_set_story_status: { Args: { _story: string; _status: ContentStoryStatus }; Returns: undefined };
  content_admin_add_story: { Args: { _title: string; _urls: string[] }; Returns: string };
  content_admin_sources: { Args: Record<string, never>; Returns: ContentSource[] };
  content_admin_save_source: {
    Args: { _id: number | null; _name: string; _url: string; _kind: ContentSourceKind; _weight: number; _enabled: boolean };
    Returns: number;
  };
  // Track C branding agents, migration 20261219100000_content_branding_agents.sql
  content_admin_brand_posts: { Args: { _view?: string; _limit?: number }; Returns: BrandPost[] };
  content_admin_brand_update_post: {
    Args: { _id: string; _body: string; _hashtags: string[]; _image_headline: string; _image_subline: string };
    Returns: undefined;
  };
  content_admin_brand_decide: { Args: { _id: string; _action: string; _note?: string | null }; Returns: BrandPostStatus };
  content_admin_brand_settings: { Args: Record<string, never>; Returns: BrandSettings };
  content_admin_brand_save_profile: {
    Args: {
      _academy_name: string; _tagline: string; _audience: string; _voice: string; _key_messages: string[];
      _website_url: string | null; _linkedin_hashtags: string[]; _instagram_hashtags: string[];
      _banned_words: string[]; _brand_color: string; _auto_approve: boolean;
    };
    Returns: undefined;
  };
  content_admin_brand_save_channel: {
    Args: {
      _platform: BrandPlatform; _enabled: boolean; _post_days: number[]; _post_time: string; _with_image: boolean;
      _account_label: string; _token_expires_on: string | null;
    };
    Returns: undefined;
  };
  content_admin_brand_save_fact: {
    Args: {
      _id: number | null; _kind: BrandFactKind; _title: string; _body: string; _link_url: string | null;
      _active: boolean; _use_until: string | null;
    };
    Returns: number;
  };
  // Track C stage C2 (videos and Instagram Reels), migration 20261220100000_content_c2_video.sql
  content_admin_videos: { Args: { _view?: string; _limit?: number }; Returns: ContentVideo[] };
  content_admin_video_make: { Args: { _story: string }; Returns: string };
  content_admin_video_update: { Args: { _id: string; _caption: string; _hashtags: string[] }; Returns: undefined };
  content_admin_video_decide: { Args: { _id: string; _action: string; _note?: string | null; _when?: string | null }; Returns: VideoStatus };
  content_admin_video_settings: { Args: Record<string, never>; Returns: VideoSettingsView };
  content_admin_video_save_settings: {
    Args: {
      _auto_render: boolean; _per_day: number; _slots: string[]; _language: string; _voice: string; _speed: number;
      _cta: string; _hashtags: string[]; _instagram_enabled: boolean;
    };
    Returns: undefined;
  };
  // Track C stage C3 (YouTube Shorts), migration 20261221100000_content_c3_youtube.sql
  content_admin_youtube_list: { Args: { _ids: string[] }; Returns: YoutubeInfo[] };
  content_admin_youtube_update: { Args: { _id: string; _title: string; _description: string }; Returns: undefined };
  content_admin_youtube_retry: { Args: { _id: string }; Returns: undefined };
  content_admin_youtube_save_settings: {
    Args: { _enabled: boolean; _privacy: YoutubePrivacy; _category: string; _synthetic: boolean; _link: string | null };
    Returns: undefined;
  };
  // Track C stage C4 (insights and the AI news page), migration 20261222100000_content_c4_insights.sql
  content_admin_video_metrics: { Args: { _ids: string[] }; Returns: VideoMetric[] };
  content_admin_video_insights: { Args: { _days?: number }; Returns: VideoInsights };
  // Weekly Search Console read, migration 20270109000000_search_console.sql. Parsed by src/lib/search-numbers.ts.
  content_admin_search: { Args: { _weeks?: number }; Returns: unknown };
  content_admin_news_save_settings: { Args: { _enabled: boolean }; Returns: undefined };
  content_admin_reels_trial_save: { Args: { _mode: ReelsTrial | null }; Returns: undefined };
  news_feed: { Args: { _limit?: number; _before?: string | null }; Returns: NewsFeedItem[] };
  // Standing work, migration 20261231200000_ops_standing_work.sql: write-ups the superadmin approved for the site.
  site_feed: { Args: { _kind?: "news" | "paper" | null; _limit?: number; _before?: string | null }; Returns: SiteFeedItem[] };
  // Research Shorts R2, migration 20261224100000_content_research_r2.sql
  content_admin_research: { Args: Record<string, never>; Returns: ResearchAdminView };
  content_admin_research_save_settings: { Args: { _enabled: boolean; _per_day: number; _max_age_days: number }; Returns: undefined };
  content_admin_research_save_topic: {
    Args: { _id: string; _label: string; _categories: string[]; _keywords: string[]; _enabled: boolean };
    Returns: undefined;
  };
};

export type VideoStatus = "queued" | "rendering" | "review" | "approved" | "publishing" | "published" | "rejected" | "failed";
export type ContentVideo = {
  id: string;
  story_id: string;
  story_title: string;
  source_urls: string[];
  status: VideoStatus;
  headline: string | null;
  points: string[];
  narration: string | null;
  caption: string | null;
  hashtags: string[];
  duration_s: number | null;
  size_bytes: number | null;
  video_path: string | null;
  cover_path: string | null;
  voice: string | null;
  scheduled_for: string | null;
  admin_note: string | null;
  permalink: string | null;
  attempts: number;
  render_attempts: number;
  last_error: string | null;
  rendered_at: string | null;
  published_at: string | null;
  created_at: string;
};
export type VideoSettings = {
  auto_render: boolean;
  per_day: number;
  slots: string[];
  language: string;
  voice: string;
  speed: number;
  cta: string;
  hashtags: string[];
  instagram_enabled: boolean;
  last_published_at: string | null;
  last_error: string | null;
  updated_at: string;
  youtube_enabled: boolean;
  youtube_enabled_at: string | null;
  youtube_privacy: YoutubePrivacy;
  youtube_category: string;
  youtube_synthetic: boolean;
  youtube_link: string | null;
  youtube_last_posted_at: string | null;
  youtube_last_error: string | null;
  news_page_enabled: boolean;
  reels_trial: ReelsTrial | null;
};
export type ReelsTrial = "MANUAL" | "SS_PERFORMANCE";
export type VideoMetric = {
  video_id: string;
  platform: "instagram" | "youtube";
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saves: number | null;
  shares: number | null;
  avg_watch_ms: number | null;
  measured_at: string;
  last_error: string | null;
};
export type InsightTotals = { videos: number; views: number; reach: number; likes: number; comments: number; saves: number; shares: number };
export type VideoInsights = {
  days: number;
  totals: Partial<Record<"instagram" | "youtube", InsightTotals>>;
  by_hour: { hour: number; videos: number; avg_views: number }[];
  top: { video_id: string; headline: string; posted_at: string; views: number }[];
};
/** One write-up on the site's news page (public.site_feed): a news story or an AI paper explained. */
export type SiteFeedItem = {
  id: string;
  kind: "news" | "paper";
  headline: string;
  summary: string;
  source_urls: string[];
  published_at: string;
};

export type NewsFeedItem = {
  id: string;
  headline: string;
  summary: string;
  outlets: string[];
  source_urls: string[];
  posted_at: string;
  youtube_id: string | null;
  instagram_url: string | null;
};
export type YoutubePrivacy = "public" | "unlisted" | "private";
export type YoutubeStatus = "pending" | "uploading" | "posted" | "failed";
export type YoutubeInfo = {
  video_id: string;
  youtube_title: string | null;
  youtube_description: string | null;
  youtube_status: YoutubeStatus | null;
  youtube_id: string | null;
  youtube_error: string | null;
  youtube_posted_at: string | null;
};
export type VideoSettingsView = {
  settings: VideoSettings;
  counts: Partial<Record<VideoStatus, number>> | null;
  next_slot: string;
};

export type ContentStoryStatus = "candidate" | "picked" | "dropped";
export type ContentSourceKind = "rss" | "hn";
export type OnSiteStory = { id: string; title: string; summary: string; kind: "news" | "paper"; on_site_since: string };
export type ContentStory = {
  id: string;
  title: string;
  summary: string | null;
  script: string | null;
  source_urls: string[];
  status: ContentStoryStatus;
  origin: "feed" | "manual" | "external" | "research";
  score: number;
  relevance: number | null;
  item_count: number;
  first_published_at: string | null;
  summarised_at: string | null;
  last_error: string | null;
  created_at: string;
};
export type ContentSource = {
  id: number;
  name: string;
  url: string;
  kind: ContentSourceKind;
  weight: number;
  enabled: boolean;
  last_fetched_at: string | null;
  last_error: string | null;
  item_count: number;
};

export type BrandPostStatus = "review" | "redraft" | "approved" | "publishing" | "published" | "rejected" | "failed";
export type BrandPost = {
  id: string;
  platform: BrandPlatform;
  kind: BrandPostKind;
  status: BrandPostStatus;
  slot_at: string;
  scheduled_for: string;
  body: string;
  hashtags: string[];
  image_headline: string | null;
  image_subline: string | null;
  admin_note: string | null;
  fact_id: number | null;
  fact_kind: BrandFactKind | null;
  fact_title: string | null;
  story_id: string | null;
  story_title: string | null;
  permalink: string | null;
  attempts: number;
  last_error: string | null;
  llm_model: string | null;
  published_at: string | null;
  created_at: string;
};
export type BrandProfileRow = {
  academy_name: string;
  tagline: string | null;
  audience: string;
  voice: string;
  key_messages: string[];
  website_url: string | null;
  linkedin_hashtags: string[];
  instagram_hashtags: string[];
  banned_words: string[];
  brand_color: string;
  auto_approve: boolean;
};
export type BrandChannel = {
  platform: BrandPlatform;
  enabled: boolean;
  post_days: number[];
  post_time: string;
  with_image: boolean;
  account_label: string | null;
  token_expires_on: string | null;
  last_published_at: string | null;
  last_error: string | null;
};
export type BrandFact = {
  id: number;
  kind: BrandFactKind;
  title: string;
  body: string;
  link_url: string | null;
  active: boolean;
  use_until: string | null;
  times_used: number;
  last_used_at: string | null;
};
export type BrandSettings = {
  profile: BrandProfileRow;
  channels: BrandChannel[];
  facts: BrandFact[];
  counts: Partial<Record<BrandPostStatus, number>> | null;
};

/** Agent team stage S1 (orchestrator), migration 20261222200000_ops_s1_orchestrator.sql. Typed by hand like ContentFunctions. */
type OpsFunctions = {
  ops_admin_inbox: { Args: Record<string, never>; Returns: InboxItem[] };
  ops_admin_team: { Args: Record<string, never>; Returns: TeamAgent[] };
  ops_admin_runs: { Args: { _agent?: string | null; _limit?: number }; Returns: AgentRun[] };
  ops_admin_set_agent: { Args: { _key: string; _enabled: boolean }; Returns: undefined };
  ops_admin_settings: { Args: Record<string, never>; Returns: OpsSettings[] };
  ops_admin_save_settings: { Args: { _digest_enabled: boolean; _replace_review_mail: boolean }; Returns: undefined };
  // Stage S2 (Planner), migration 20261222300000_ops_s2_planner.sql
  ops_admin_plans: { Args: { _limit?: number }; Returns: WeekPlan[] };
  ops_admin_plan_items: { Args: { _plan: string }; Returns: PlanItem[] };
  ops_admin_plan_make: { Args: { _week_start: string }; Returns: string };
  ops_admin_plan_decide: { Args: { _plan: string; _action: "approve" | "reopen" }; Returns: undefined };
  ops_admin_plan_item_update: { Args: { _item: number; _dropped: boolean; _brief: string | null }; Returns: undefined };
};
// Stage S4 (learning team), migration 20261222400000_ops_s4_learning.sql
type LearnFunctions = {
  learn_tutor_enabled: { Args: Record<string, never>; Returns: boolean };
  learn_ask: { Args: { _lesson: string; _question: string }; Returns: string };
  learn_my_questions: { Args: { _lesson: string }; Returns: MyQuestion[] };
  // Web resources for a lesson and how someone likes to learn (migration 20270108000000_desk_tools.sql).
  learn_my_style: { Args: Record<string, never>; Returns: string | null };
  learn_set_style: { Args: { _style: string }; Returns: undefined };
  learn_lesson_resources: { Args: { _lesson: string }; Returns: LessonResource[] };
  learn_find_resources: { Args: { _lesson: string; _kind: string }; Returns: string };
  learn_hide_resource: { Args: { _id: string }; Returns: undefined };
  ops_admin_routine_answers: { Args: Record<string, never>; Returns: RoutineAnswers[] };
  ops_owner_routine_answers: { Args: { _on: boolean }; Returns: undefined };
  // The front office, migration 20270110000000 (docs/automation/operations.md).
  ops_admin_operations: { Args: Record<string, never>; Returns: Operations };
  // Agent activity, migration 20270112000000 (docs/automation/agent-activity.md).
  ops_admin_activity: { Args: { _days?: number }; Returns: Activity };
  ops_admin_traces: { Args: { _days?: number; _agent?: string | null; _limit?: number }; Returns: Trace[] };
  // Hand-overs, migration 20270113000000 (docs/automation/hand-overs.md).
  ops_admin_hand_overs: { Args: Record<string, never>; Returns: HandOvers };
  ops_owner_hand_over: { Args: { _action: HandOver; _on: boolean }; Returns: undefined };
  ops_owner_auto_mark: { Args: { _id: number; _verdict: "right" | "wrong" }; Returns: undefined };
  ops_owner_desk_auto: { Args: { _action: OfficeAction; _on: boolean }; Returns: undefined };
  ops_owner_mail_switch: { Args: { _on: boolean }; Returns: undefined };
  ops_svc_answer_facts: { Args: { _task: number }; Returns: Json };
  ops_svc_mail_new: { Args: { _ids: string[] }; Returns: string[] };
  ops_svc_mail_receive: { Args: { _mail: Json }; Returns: string };
  ops_svc_mail_result: { Args: { _ok: boolean; _error: string | null }; Returns: undefined };
  ops_svc_mail_turn: { Args: Record<string, never>; Returns: Json };
  ops_svc_office_ready: { Args: Record<string, never>; Returns: boolean };
  // Instant tutor (service role only).
  learn_instant_claim: {
    Args: { _id: string; _daily?: number };
    Returns: { id: string; question: string; course_title: string; lesson_title: string | null; context: Json }[];
  };
  learn_instant_save: { Args: { _id: string; _answer: string; _confident: boolean; _sources: string[] }; Returns: string | null };
  learn_instant_failed: { Args: { _id: string; _error: string }; Returns: string | null };
  // The clock and the text agents that run in the website (service role only), migration 20261224500000.
  ops_svc_tick: { Args: { _dispatch: boolean; _alert: boolean }; Returns: Json };
  ops_svc_clock_undo: { Args: { _keys: string[]; _error: string }; Returns: number };
  ops_svc_clock_ok: { Args: Record<string, never>; Returns: boolean };
  ops_svc_route_result: { Args: { _ok: boolean; _detail: string | null }; Returns: undefined };
  ops_svc_run_start: { Args: { _agent: string; _job: string }; Returns: number | null };
  ops_svc_run_finish: { Args: { _run: number; _ok: boolean; _items: number | null; _error: string | null }; Returns: undefined };
  ops_svc_task_claim: {
    Args: { _agent: string; _limit: number };
    Returns: { id: number; type: string; input: Json; attempts: number; parent_id: number | null; root_id: number }[];
  };
  ops_svc_task_context: { Args: { _task: number }; Returns: Json };
  ops_svc_task_finish: { Args: { _task: number; _output: Json; _handoffs: Json; _memory: Json }; Returns: number[] };
  ops_svc_task_fail: { Args: { _task: number; _error: string }; Returns: string | null };
  ops_svc_question_claim: {
    Args: { _limit: number };
    Returns: { id: string; question: string; course_title: string; lesson_title: string | null; context: Json; attempt: number }[];
  };
  ops_svc_question_save: { Args: { _id: string; _answer: string; _confident: boolean; _sources: string[] }; Returns: string | null };
  ops_svc_question_failed: { Args: { _id: string; _error: string }; Returns: string | null };
  // Help replies that may go out without the owner, migration 20261228000000.
  ops_svc_help_test: { Args: Record<string, never>; Returns: Json };
  ops_svc_help_test_save: {
    Args: {
      _test: number; _total: number; _prompts: string[]; _models: string[]; _key: string; _kind: string; _request: string;
      _reply: string | null; _sendable: boolean; _wrong: boolean;
    };
    Returns: string;
  };
  ops_owner_set_level: { Args: { _action: string; _level: PolicyLevel; _anyway: boolean }; Returns: PolicyLevel };
  ops_owner_help_test: { Args: { _start: boolean }; Returns: undefined };
  ops_owner_sample_mark: { Args: { _kind: string; _id: string; _verdict: string }; Returns: PolicyLevel };
  ops_admin_autonomy: { Args: Record<string, never>; Returns: Json };
  ops_admin_help_checks: { Args: Record<string, never>; Returns: HelpCheck[] };
  help_my_requests: { Args: Record<string, never>; Returns: HelpTicket[] };
  help_reopen: { Args: { _ticket: string; _note: string | null }; Returns: undefined };
  help_admin_requests: { Args: { _status: HelpStatusFilter; _limit: number }; Returns: AdminHelpTicket[] };
  ops_svc_desk_turn: { Args: Record<string, never>; Returns: Json };
  ops_svc_desk_sent: { Args: { _notice: number | null; _message: number | null; _error: string | null }; Returns: undefined };
  ops_svc_desk_tap: { Args: { _chat: number; _code: string; _decision: "approve" | "reject" }; Returns: Json };
  ops_svc_desk_link: { Args: { _chat: number; _code: string }; Returns: boolean };
  ops_svc_desk_stop: { Args: { _chat: number }; Returns: boolean };
  ops_svc_desk_list: { Args: { _chat: number }; Returns: Json };
  ops_admin_waiting: { Args: Record<string, never>; Returns: WaitingItem[] };
  ops_admin_policy: { Args: Record<string, never>; Returns: PolicyRow[] };
  ops_admin_desk: { Args: Record<string, never>; Returns: DeskState[] };
  ops_admin_week: { Args: Record<string, never>; Returns: Json };
  ops_owner_desk_decide: { Args: { _kind: string; _id: string; _decision: string; _stamp: string }; Returns: undefined };
  ops_owner_desk_code: { Args: Record<string, never>; Returns: string };
  ops_owner_desk_unlink: { Args: Record<string, never>; Returns: undefined };
  ops_owner_stop: { Args: { _stop: boolean }; Returns: undefined };
  ops_llm_budget: { Args: Record<string, never>; Returns: LlmBudgetRow[] };
  ops_llm_budget_set: { Args: { _team: string; _calls: number }; Returns: undefined };
  // The agent team around the clock, phase A (migration 20261226700000_ops_agents_24x7.sql).
  ops_svc_agent_routes: { Args: Record<string, never>; Returns: { agent: string; route: string }[] };
  ops_admin_routes: { Args: Record<string, never>; Returns: LlmRoute[] };
  ops_admin_agent_models: { Args: Record<string, never>; Returns: AgentModel[] };
  ops_agent_route_set: { Args: { _agent: string; _route: string }; Returns: undefined };
  ops_hub_capacity: { Args: Record<string, never>; Returns: HubCapacityRow[] };
  ops_admin_health: { Args: Record<string, never>; Returns: HealthCheck[] };
  learn_admin_settings: { Args: Record<string, never>; Returns: LearnSettings[] };
  learn_admin_save_settings: {
    Args: { _tutor_enabled: boolean; _tutor_auto_answer: boolean; _nudge_inactive: boolean; _nudge_certificate: boolean };
    Returns: undefined;
  };
  learn_admin_live_reminders: { Args: Record<string, never>; Returns: boolean };
  learn_admin_save_live_reminders: { Args: { _on: boolean }; Returns: undefined };
  learn_admin_first_week: { Args: Record<string, never>; Returns: FirstWeekEmail[] };
  learn_owner_save_first_week: { Args: { _key: string; _subject: string; _body: string; _on: boolean }; Returns: undefined };
  learn_set_reminders: { Args: { _token: string; _on: boolean }; Returns: boolean };
  // Warm learners and course suggestions (migration 20270105000000_warm_learners.sql).
  learn_note_source: { Args: { _source: string; _medium?: string | null; _campaign?: string | null; _landing?: string | null }; Returns: undefined };
  learn_note_course_view: { Args: { _slug: string; _checkout?: boolean }; Returns: undefined };
  learn_my_offers: { Args: Record<string, never>; Returns: boolean };
  learn_set_my_offers: { Args: { _on: boolean }; Returns: undefined };
  learn_my_suggestion: { Args: Record<string, never>; Returns: CourseSuggestion[] };
  learn_hide_suggestion: { Args: { _slug: string }; Returns: undefined };
  learn_admin_suggest: { Args: Record<string, never>; Returns: SuggestSettings[] };
  learn_admin_warm_learners: { Args: { _limit?: number }; Returns: WarmLearner[] };
  learn_admin_signup_sources: { Args: { _days?: number }; Returns: SignupSourceRow[] };
  learn_admin_save_suggest_card: { Args: { _on: boolean }; Returns: undefined };
  learn_owner_save_suggest_email: { Args: { _subject: string; _body: string; _on: boolean }; Returns: undefined };
  learn_admin_lessons: { Args: Record<string, never>; Returns: LearnLesson[] };
  learn_admin_request_draft: { Args: { _lesson: string; _kind: "notes" | "quiz"; _brief: string | null }; Returns: string };
  learn_admin_drafts: { Args: { _status?: string; _limit?: number }; Returns: LessonDraft[] };
  learn_admin_draft_decide: { Args: { _id: string; _action: "accept" | "reject" | "redo"; _note?: string | null }; Returns: undefined };
  learn_admin_questions: { Args: { _status?: string; _limit?: number }; Returns: TutorQuestion[] };
  learn_admin_question_answer: { Args: { _id: string; _answer: string }; Returns: undefined };
  learn_admin_question_close: { Args: { _id: string }; Returns: undefined };
};
export type MyQuestion = {
  id: string; question: string; status: "waiting" | "answered" | "closed"; answer: string | null; answered_by: "tutor" | "staff" | null;
  created_at: string; answered_at: string | null;
};
export type LearnSettings = { tutor_enabled: boolean; tutor_auto_answer: boolean; nudge_inactive: boolean; nudge_certificate: boolean };
export type FirstWeekEmail = {
  key: "first_start" | "first_ask" | "first_week"; subject: string; body: string; enabled: boolean; approved_at: string | null; sent_30d: number;
};
/** The one paid course shown on a warm learner's dashboard, and whether they asked for suggestions by email. */
export type CourseSuggestion = { course_slug: string; course_title: string; course_subtitle: string | null; offers_on: boolean };
export type SuggestSettings = {
  in_app: boolean; subject: string; body: string; email_on: boolean; approved_at: string | null; sent_30d: number; warm: number; opted_in: number;
};
export type WarmLearner = {
  user_id: string; full_name: string | null; email: string; score: number; reasons: string[]; course_title: string | null;
  course_slug: string | null; offers_on: boolean; suggested_at: string | null; source: string | null;
};
export type SignupSourceRow = { source: string; medium: string | null; campaign: string | null; signups: number };
export type LearnLesson = {
  course_id: string; course_title: string; course_status: string; module_title: string; lesson_id: string; lesson_title: string;
  lesson_kind: string; has_text: boolean; quiz_questions: number; open_draft: string | null;
};
export type DraftQuestion = { prompt: string; options: { id: string; text: string }[]; correct: string[]; explanation: string | null };
export type LessonDraft = {
  id: string; course_title: string; lesson_id: string; lesson_title: string; kind: "notes" | "quiz"; brief: string | null; status: string;
  body_md: string | null; questions: DraftQuestion[] | null; last_error: string | null; attempts: number; created_at: string; updated_at: string;
};
export type TutorQuestion = {
  id: string; learner_name: string | null; course_title: string; lesson_title: string | null; question: string; status: string;
  answer: string | null; answered_by: string | null; confident: boolean; source_titles: string[] | null; created_at: string;
  answered_at: string | null;
};
export type InboxItem = { key: string; kind: InboxKind; label: string; count: number; oldest_at: string | null; href: string };
export type TeamAgent = {
  key: string; name: string; squad: Squad; job: string; built: boolean; enabled: boolean; stopped_at: string | null;
  consecutive_failures: number; last_run_at: string | null; last_ok_at: string | null; last_error: string | null;
  runs_7d: number; failed_7d: number;
};
export type AgentRun = {
  id: number; agent_key: string; job: string; started_at: string; finished_at: string | null; ok: boolean | null;
  items: number | null; error: string | null;
};
export type OpsSettings = { digest_enabled: boolean; digest_replaces_review_mail: boolean; last_digest_on: string | null };
export type WeekReport = {
  from?: string; linkedin_posts?: number; instagram_posts?: number; videos?: number; video_views?: number;
  top_video?: { headline: string; views: number } | null; best_hour_ist?: number | null;
};
export type WeekPlan = {
  id: string; week_start: string; status: "review" | "approved"; items: number; dropped: number; report: WeekReport;
  decided_at: string | null; created_at: string;
};
export type PlanItem = {
  id: number; channel: "linkedin" | "instagram" | "video"; slot_at: string; kind: "fact" | "news" | "tip" | "video";
  fact_id: number | null; fact_title: string | null; brief: string | null; dropped: boolean; live_status: string | null;
};

// Agent team version 2 (runtime), migration 20261223100000_ops_v2_runtime.sql
type RuntimeFunctions = {
  is_superadmin: { Args: { _uid?: string }; Returns: boolean };
  help_submit: { Args: { _subject: string; _body: string }; Returns: string };
  help_my_tickets: { Args: Record<string, never>; Returns: HelpTicket[] };
  ops_owner_decide: {
    Args: { _task: number; _decision: "approve" | "reject" | "send_back" | "retry"; _note?: string | null; _edited?: Record<string, unknown> | null };
    Returns: string;
  };
  ops_superadmin: { Args: Record<string, never>; Returns: Superadmin[] };
  ops_admin_claim_superadmin: { Args: Record<string, never>; Returns: undefined };
  ops_owner_hand_superadmin: { Args: { _to: string }; Returns: undefined };
  ops_admin_tasks: { Args: { _view?: "waiting" | "failed" | "open" | "recent"; _limit?: number }; Returns: AgentTask[] };
  ops_admin_task_events: { Args: { _root: number }; Returns: TaskEvent[] };
  ops_admin_memory: { Args: Record<string, never>; Returns: MemoryNote[] };
  ops_owner_save_memory: { Args: { _scope: string; _key: string; _text: string }; Returns: number };
  ops_owner_delete_memory: { Args: { _scope: string; _key: string }; Returns: undefined };
  ops_admin_departments: { Args: Record<string, never>; Returns: DepartmentRow[] };
  ops_admin_audit: { Args: Record<string, never>; Returns: AuditResult[] };
  ops_admin_agents: { Args: Record<string, never>; Returns: DeptAgent[] };
  // Help desk for people, migration 20261224200000_help_desk.sql
  help_admin_tickets: { Args: { _status?: HelpStatusFilter; _limit?: number }; Returns: AdminHelpTicket[] };
  help_admin_answer: { Args: { _ticket: string; _answer: string }; Returns: undefined };
  help_admin_close: { Args: { _ticket: string }; Returns: undefined };
  // Agent team R4 (academics), migration 20261225120000_ops_r4_academics.sql
  grading_suggestion: { Args: { _submission: string }; Returns: GradingSuggestion[] };
};
export type GradingSuggestion = { feedback: string; points: number };
/** The approval desk, migration 20261226100000_ops_desk.sql. */
export type WaitingItem = {
  kind: string; id: string; label: string; title: string; body: string | null; critical: boolean; decidable: boolean;
  can_reject: boolean; created_at: string; due_at: string | null; href: string; stamp: string;
};
export type PolicyLevel = "ask" | "delayed" | "sampled" | "alone";
export type PolicyRow = { action: string; label: string; level: PolicyLevel; ceiling: PolicyLevel; critical: boolean };
/** Why a waiting help reply asks, or when it goes out by itself (ops_admin_help_checks). */
export type HelpCheck = { task_id: number; covered: boolean; reason: string | null; due_at: string | null };
export type DeskState = { stopped_at: string | null; linked_at: string | null; send_error: string | null };
/** public.ops_llm_budget(): the day's model calls per team (docs/automation/llm-budget.md). */
export type LlmBudgetRow = { team: string; label: string; live: boolean; daily_calls: number; used_today: number };
/** The worker's latest LLM hub capacity check (ops.hub_capacity, superadmin only): counts, providers' room, warnings. */
export type HubCapacitySnapshot = {
  day?: string;
  app?: { used: number; limit: number; left: number } | null;
  background?: { left: number; stops_at: number; used_by_jobs_today: number } | null;
  bulk_left?: number | null;
  live_reserve?: number;
  providers?: { provider: string; model: string; routes: string[]; paid_from: string; requests_left: number | null; tokens_left: number | null; used_share: number | null }[];
  warnings?: string[];
  analytics_error?: boolean;
};
export type HubCapacityRow = { day: string; fetched_at: string; snapshot: HubCapacitySnapshot };
/** A model route the worker knows (ops.llm_routes); private routes may carry people's own words. */
export type LlmRoute = { route: string; label: string; private: boolean };
/** An agent's route, whether it reads people's own words, and what the worker last found missing for it. */
export type AgentModel = { key: string; route: string | null; private_words: boolean; waiting_on: string | null; waiting_since: string | null };
export type HealthCheck = { key: string; label: string; ok: boolean; detail: string | null; failing_since: string | null };
export type LessonResource = { id: string; kind: "read" | "watch" | "try"; url: string; title: string; source: string; why: string };
/** What Admin > Operations can switch on (ops.action_policy). */
export type OfficeAction = "help.reply_facts" | "mail.send" | "admissions.send";
export type AutoReply = {
  id: number; action: OfficeAction; reply: string; sent_at: string; verdict: "right" | "wrong" | null; subject: string | null;
};
/** Admin > Agent activity: who hands work to whom, what is stuck, and what each agent did. Times are in seconds. */
export type Activity = {
  days: number;
  totals: {
    started: number; from_people: number; steps: number; handed_on: number; to_owner: number; owner_wait_s: number | null; alone: number;
  };
  stuck: {
    id: number; type: string; agent: string; detail: string | null; since: string;
    reason: "failed" | "claim_over" | "agent_stopped" | "agent_off" | "agent_waits" | "stop_switch" | "slow";
  }[];
  /** `giver`: an agent, "person", "schedule" or "owner" (the superadmin). `taker`: an agent or "owner". */
  flow: { giver: string; taker: string; n: number; waiting: number; wait_s: number | null }[];
  decided: { type: string; giver: string; as_is: number; edited: number; rejected: number; sent_back: number; waiting: number; handled?: number }[];
  /** Requests the agents could not answer, and the superadmin's notes on them. `handled` and this: from migration 20270113000000. */
  gaps?: { kinds: { kind: string; n: number; waiting: number; last_at: string }[]; notes: { at: string; type: string; note: string }[] };
  agents: ActivityAgent[];
};
export type ActivityAgent = {
  key: string; name: string; department: Department; on: boolean; stopped_at: string | null; waiting_on: string | null; last_run_at: string | null;
  work: { done: number; failed: number; open: number; first_try: number; slips: number; skipped: number; wait_s: number | null; work_s: number | null } | null;
  checked: { passed: number; sent_back: number } | null;
  runs: { runs: number; failed: number; items: number } | null;
  reads: string[];
};
/** One piece of work with its steps. Results only: never what a person wrote or what a reply says. */
export type Trace = { root: number; first_at: string; last_at: string; course: string; steps: TraceStep[] };
export type TraceStep = {
  id: number; parent: number | null; type: string; agent: string | null; outward: boolean; state: TaskState;
  created_at: string; started_at: string | null; ended_at: string | null; tries: number; errors: string[];
  prompt: string | null; model: string | null; persona: string | null; memory: string[]; result: Record<string, Json>;
};

/** Admin > Approvals > Handed over: the switches that are on, and what the agents finished. */
export type HandOvers = {
  on: HandOver[];
  stopped: boolean;
  /** Agents that are off or stopped. */
  away: string[];
  counts: Partial<Record<HandOver, { done: number; wrong: number }>>;
  recent: {
    id: number; action: HandOver; title: string; text: string; done_at: string; verdict: "right" | "wrong" | null;
    sections: { label: string; text: string }[]; href: string | null;
  }[];
};

/** Admin > Operations: the last 30 days, the switches and the latest replies sent without the superadmin. */
export type Operations = {
  levels: Record<OfficeAction, string>;
  stopped: boolean;
  mailbox: { enabled: boolean; last_ok_at: string | null; last_error: string | null };
  onboarding: { signed_up: number; welcomed: number; suggested: number; joined_course: number; did_lesson: number };
  help: { received: number; by_email: number; open: number; answered: number; answered_alone: number };
  mail: { read: number; ticket: number; question: number; ignored: number; unverified: number; over_limit: number; answered_alone: number };
  payments: { questions: number; open_orders: number; paid: number; paid_not_opened: number };
  emails: { sent: number; waiting: number; failed: number };
  waiting_for_you: Record<string, number>;
  recent: AutoReply[];
};
/** The switch for routine help replies on Admin > Approvals. */
export type RoutineAnswers = { is_on: boolean; sent_7d: number; open_now: number };
export type HelpTicket = {
  id: string; subject: string; body: string; status: "open" | "answered" | "closed"; answer: string | null; answered_at: string | null;
  created_at: string;
  // From help_my_requests and help_admin_requests (migration 20261228000000); missing in the older functions.
  answered_by?: "desk" | "person" | null; can_reopen?: boolean; follow_up?: string | null;
};
export type HelpStatusFilter = "open" | "answered" | "closed" | "all";
export type AdminHelpTicket = HelpTicket & {
  user_id: string; email: string | null; full_name: string | null; category: string | null;
  reopened_at?: string | null; holding_at?: string | null;
};
export type Superadmin = { user_id: string; email: string; full_name: string | null; is_me: boolean };
export type AgentTask = {
  id: number; type: string; state: TaskState; department: Department; agent: string | null; outward: boolean;
  input: Record<string, unknown>; output: Record<string, unknown> | null; attempts: number; error: string | null;
  owner_note: string | null; parent_id: number | null; root_id: number; decided_at: string | null; created_at: string; updated_at: string;
};
export type TaskEvent = { id: number; task_id: number | null; kind: string; from_state: string | null; to_state: string | null; actor: string; at: string };
export type MemoryNote = { scope: string; key: string; value: unknown; version: number; written_by: string; source_task: number | null; updated_at: string };
export type DepartmentRow = { key: Department; name: string; mission: string; agents: number; built: number; open_tasks: number; waiting: number };
export type AuditResult = { last_audit: Record<string, number> | null; last_audit_at: string | null };
export type DeptAgent = TeamAgent & { department: Department; route: string | null };

// Research Shorts R2
export type ResearchTopic = {
  id: string; label: string; categories: string[]; keywords: string[]; enabled: boolean; sort: number; last_used_at: string | null;
  updated_at: string;
};
export type ResearchPaper = {
  id: string; arxiv_id: string; topic_id: string; title: string; published: string; url: string; upvotes: number;
  status: "found" | "queued" | "failed"; last_error: string | null; created_at: string; video_id: string | null; video_status: VideoStatus | null;
};
export type ResearchAdminView = {
  settings: { enabled: boolean; per_day: number; max_age_days: number; updated_at: string };
  topics: ResearchTopic[];
  papers: ResearchPaper[];
};

/** Trust basics on course pages (market gap report), migration 20261224600000_trust_basics.sql. */
type TrustFunctions = {
  course_public_extras: { Args: { _course_id: string }; Returns: CoursePublicExtras | null };
  site_live_summary: { Args: Record<string, never>; Returns: SiteLiveSummary };
  /** Lessons of a published course that carry a video (ids only), migration 20261231300000. */
  course_video_lessons: { Args: { _course_id: string }; Returns: string[] };
  staff_instructor_profile: { Args: { _course_id: string }; Returns: InstructorProfile & { updated_at: string | null } };
  staff_save_instructor_profile: {
    Args: { _course_id: string; _headline: string | null; _bio: string | null; _link_url: string | null };
    Returns: undefined;
  };
  review_mine: { Args: { _course_id: string }; Returns: MyReview };
  review_submit: { Args: { _course_id: string; _rating: number; _body: string }; Returns: ReviewStatus };
  review_admin_list: { Args: { _status?: ReviewStatusFilter; _limit?: number }; Returns: AdminReview[] };
  review_admin_decide: { Args: { _review: string; _action: "approve" | "hide" }; Returns: ReviewStatus };
  // Production hardening, migration 20270101100000_security_hardening.sql
  verify_audit_chain: { Args: Record<string, never>; Returns: AuditChainCheck[] };
  log_admin_denied: { Args: { _path: string }; Returns: undefined };
  check_keyed_rate_limit: { Args: { _bucket: string; _subject: string; _max: number; _window_seconds: number }; Returns: boolean };
  record_auth_event: { Args: { _action: AuthEventAction; _who: string; _metadata?: Json }; Returns: undefined };
};
export type AuditChainCheck = { ok: boolean; rows_checked: number; first_bad_seq: number | null; head_seq: number | null; head_hash: string | null };
export type AuthEventAction = "auth.otp_requested" | "auth.otp_verified" | "auth.otp_failed" | "auth.otp_limited";
export type InstructorProfile = { headline: string | null; bio: string | null; link_url: string | null };
export type PublicReview = { rating: number; body: string; author: string; created_at: string };
export type CoursePublicExtras = {
  instructor: InstructorProfile | null;
  review_count: number;
  rating_avg: number | null;
  reviews: PublicReview[];
  next_live: { title: string; starts_at: string; duration_minutes: number } | null;
};
export type SiteLiveSummary = { upcoming: number; next_starts_at: string | null };
export type ReviewStatus = "pending" | "approved" | "hidden";
export type ReviewStatusFilter = ReviewStatus | "all";
export type MyReview = {
  can_review: boolean;
  review: { rating: number; body: string; status: ReviewStatus; updated_at: string } | null;
};
export type AdminReview = {
  id: string; course_id: string; course_title: string; rating: number; body: string; status: ReviewStatus;
  author_label: string; email: string; created_at: string; updated_at: string; decided_at: string | null;
};

/** Learner support (market gap report), migration 20261224700000_learner_support.sql. */
type SupportFunctions = {
  discussion_threads: { Args: { _course_id: string }; Returns: DiscussionList };
  discussion_thread: { Args: { _thread_id: string }; Returns: DiscussionThreadView };
  discussion_post: { Args: { _course_id: string; _title: string; _body: string }; Returns: string };
  discussion_reply: { Args: { _thread_id: string; _body: string }; Returns: string };
  discussion_moderate: { Args: { _thread_id: string | null; _reply_id: string | null; _action: DiscussionAction }; Returns: undefined };
  discussion_admin_open: { Args: { _limit?: number }; Returns: OpenQuestion[] };
  session_request_submit: { Args: { _kind: SessionKind; _course_id: string | null; _note: string; _preferred_times: string | null }; Returns: string };
  session_request_mine: { Args: Record<string, never>; Returns: MySessions };
  session_request_cancel: { Args: { _id: string }; Returns: undefined };
  session_admin_list: { Args: { _status?: SessionStatusFilter; _limit?: number }; Returns: AdminSessionRequest[] };
  session_admin_update: {
    Args: { _id: string; _status: "scheduled" | "done" | "declined"; _scheduled_at: string | null; _meeting_url: string | null; _staff_note: string | null };
    Returns: undefined;
  };
};
export type DiscussionAction = "pin" | "unpin" | "hide" | "show" | "reopen" | "answered";
export type DiscussionThreadRow = {
  id: string; title: string; status: "open" | "answered"; pinned: boolean; hidden: boolean; reply_count: number;
  author: string; mine: boolean; created_at: string; last_activity_at: string;
};
export type DiscussionList = { can_moderate: boolean; threads: DiscussionThreadRow[] };
/** `by_agent`: the agent that wrote it, and then no author (migration 20270113000000). */
export type DiscussionReply = { id: string; body: string; by_staff: boolean; by_agent?: string | null; hidden: boolean; author: string | null; mine: boolean; created_at: string };
export type DiscussionThreadView = {
  can_moderate: boolean;
  thread: Omit<DiscussionThreadRow, "reply_count" | "last_activity_at"> & { course_id: string; body: string };
  replies: DiscussionReply[];
};
export type OpenQuestion = { id: string; course_slug: string; course_title: string; title: string; author: string; reply_count: number; created_at: string };
export type SessionKind = "capstone_review" | "mock_interview" | "resume_review" | "career_chat" | "doubt_session";
export type SessionStatus = "requested" | "scheduled" | "done" | "declined" | "cancelled";
export type SessionStatusFilter = SessionStatus | "all";
export type MySession = {
  id: string; kind: SessionKind; course_title: string | null; note: string; preferred_times: string | null; status: SessionStatus;
  scheduled_at: string | null; meeting_url: string | null; staff_note: string | null; created_at: string;
};
export type MySessions = { eligible: boolean; requests: MySession[] };
export type AdminSessionRequest = Omit<MySession, "course_title"> & { course_title: string | null; full_name: string | null; email: string };

/** Two tiers per course, migration 20261226300000_course_tiers.sql. */
type TierFunctions = {
  staff_save_cohort_tier: {
    Args: { _course_id: string; _price_paise: number | null; _starts_on: string | null; _seats: number | null; _details: string | null };
    Returns: undefined;
  };
  quote_order_tier: { Args: { _course_id: string; _coupon_code: string | null; _tier: CourseTier }; Returns: Json };
  create_order_tier: { Args: { _course_id: string; _coupon_code: string | null; _tier: CourseTier }; Returns: Json };
  my_course_tier: { Args: { _course_id: string }; Returns: CourseTier | null };
};
export type CourseTier = "self_paced" | "cohort";

/** Soft-skills check on the career page, migration 20261231000000_career_skill_check.sql. */
type CareerFunctions = {
  career_skills_public: { Args: Record<string, never>; Returns: CareerSkills };
  skill_check_start: { Args: { _consent: boolean; _adult: boolean }; Returns: string };
  skill_check_open: { Args: Record<string, never>; Returns: SkillCheckOpen | null };
  skill_check_submit: { Args: { _check_id: string; _answers: { id: string; best: string; worst: string }[] }; Returns: undefined };
  skill_check_result: { Args: Record<string, never>; Returns: SkillCheckResult | null };
  skill_check_delete_mine: { Args: Record<string, never>; Returns: undefined };
  skill_check_totals: { Args: Record<string, never>; Returns: SkillCheckTotals };
  skill_check_purge: { Args: Record<string, never>; Returns: number };
};
export type SituationOption = { id: string; text: string };
export type CareerSkill = { slug: string; title: string; summary: string; course_slug: string; lesson_slug: string };
export type CareerSkills = { open: boolean; skills: CareerSkill[] };
export type SkillCheckOpen = { id: string; situations: { id: string; body: string; options: SituationOption[] }[] };
export type SkillAnswer = {
  body: string; options: SituationOption[]; picked_best: string; picked_worst: string;
  best: string; worst: string; best_why: string; worst_why: string;
};
export type SkillResult = {
  slug: string; title: string; summary: string; points: number; max: number;
  course_slug: string | null; lesson_slug: string | null; answers: SkillAnswer[];
};
export type SkillCheckResult = { submitted_at: string; skills: SkillResult[] };
export type SkillCheckTotals = { enough: boolean; skills: { title: string; people: number; average: number }[] };

/** Share links for tutor answers, migration 20270101000000_shared_tutor_answers.sql. */
type ShareFunctions = {
  learn_share_answer: { Args: { _question: string }; Returns: string };
  learn_revoke_shared_answer: { Args: { _token: string }; Returns: boolean };
  shared_answer_by_token: { Args: { _token: string }; Returns: SharedAnswer[] };
};
/** What the public share page shows: the copied question and answer and where they came from. Nothing about who asked. */
export type SharedAnswer = {
  question: string; answer: string; answered_by: "tutor" | "staff"; course_title: string; course_slug: string;
  lesson_title: string | null; lesson_slug: string | null; shared_at: string;
};

/** Coding practice, migration 20270102000000_coding_practice.sql. */
type PracticeFunctions = {
  coding_profile_mine: { Args: Record<string, never>; Returns: CodingProfile };
  coding_profile_save: {
    Args: { _codeforces: string; _codewars: string; _hackerrank: string; _leetcode: string; _certificates: string[] };
    Returns: undefined;
  };
  practice_set_done: { Args: { _problem: string; _done: boolean }; Returns: undefined };
  coding_profile_delete: { Args: Record<string, never>; Returns: undefined };
  coding_profile_set_stats: {
    Args: { _user_id: string; _site: "codeforces" | "codewars"; _username: string; _stats: SiteStats; _solved: string[] };
    Returns: boolean;
  };
};
/** What we read from an outside coding site. */
export type SiteStats = {
  /** ok: read now. not_found: the site has no such user. unavailable: no answer; older totals are kept. */
  state: "ok" | "not_found" | "unavailable";
  tried_at: string;
  checked_at?: string;
  solved?: number;
  /** Codeforces rating or Codewars honor. */
  points?: number;
  rank?: string;
};
export type CodingProfile = {
  codeforces: string | null; codewars: string | null; hackerrank: string | null; leetcode: string | null;
  certificates: string[]; stats: { codeforces?: SiteStats; codewars?: SiteStats }; done: string[];
};

/** Coding tests, migration 20270103000000_coding_tests.sql. */
type CodingTestFunctions = {
  coding_tests_mine: { Args: Record<string, never>; Returns: CodingTestSummary[] };
  coding_test_start: { Args: { _test: string }; Returns: string };
  coding_attempt_view: { Args: { _attempt: string }; Returns: CodingAttemptView };
  coding_submit: { Args: { _attempt: string; _question: string; _code: string }; Returns: string };
  coding_attempt_finish: { Args: { _attempt: string }; Returns: undefined };
  coding_admin_overview: { Args: Record<string, never>; Returns: CodingAdminOverview };
  coding_admin_set_status: { Args: { _test: string; _status: CodingTestStatus }; Returns: undefined };
  coding_admin_set_marking: { Args: { _enabled: boolean }; Returns: undefined };
  // Service role only: the one call that returns hidden tests.
  coding_svc_claim: { Args: { _submission?: string }; Returns: CodingJob | null };
  coding_svc_result: { Args: { _submission: string; _try: number; _passed: number; _total: number; _outcome: CodingOutcome }; Returns: boolean };
  coding_svc_release: { Args: { _submission: string; _try: number; _why: string; _pause_minutes?: number }; Returns: boolean };
};
export type CodingTestStatus = "draft" | "trial" | "open";
export type CodingLanguage = "python" | "javascript" | "typescript" | "sql";
export type CodingOutcome = "ok" | "wrong" | "error" | "slow";
export type CodingTestCase = { name: string; before?: string; after?: string; expect: string };
export type CodingJob = { id: string; try: number; language: CodingLanguage; code: string; tests: CodingTestCase[] };
/** `pct` counts the best marked answer to each question; `waiting` answers are not in it yet. */
type CodingScore = { pct: number; waiting: number; failed: number };
export type CodingTestSummary = {
  id: string; title: string; description: string; minutes: number; max_attempts: number; pass_pct: number;
  status: CodingTestStatus; questions: number; languages: CodingLanguage[];
  attempts: ({ id: string; attempt_no: number; started_at: string; live: boolean } & CodingScore)[];
};
export type CodingAnswer = {
  id: string; code: string; status: "waiting" | "running" | "done" | "failed";
  passed: number | null; total: number | null; outcome: CodingOutcome | null; created_at: string;
};
export type CodingAttemptQuestion = {
  id: string; title: string; language: CodingLanguage; level: number; points: number; prompt_md: string; starter: string;
  samples: CodingTestCase[];
  /** Newest first. */
  answers: CodingAnswer[];
};
export type CodingAttemptView = {
  id: string; title: string; attempt_no: number; max_attempts: number; pass_pct: number; server_now: string; deadline_at: string;
  live: boolean; marking_paused: boolean; questions: CodingAttemptQuestion[];
} & CodingScore;
export type CodingAdminOverview = {
  marking: { enabled: boolean; monthly_cap: number; runs: number; paused: boolean; paused_until: string | null; paused_why: string | null };
  waiting: number; failed: number;
  tests: { id: string; title: string; status: CodingTestStatus; minutes: number; pass_pct: number; max_attempts: number; questions: number; learners: number; attempts: number }[];
  questions: { title: string; language: CodingLanguage; level: number; answers: number; full_marks: number; slow: number }[];
};
