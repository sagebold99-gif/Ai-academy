// Thin facade over the generated types so app code imports stable names.
// Regenerate with: supabase gen types typescript --local > apps/web/src/lib/database.generated.ts
import type { Database as Generated, Tables, Enums } from "./database.generated";
import type { BrandFactKind, BrandPlatform, BrandPostKind } from "@academy/shared/brand";

export type Database = Omit<Generated, "public"> & {
  public: Omit<Generated["public"], "Functions"> & { Functions: Generated["public"]["Functions"] & ContentFunctions };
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
};

export type ContentStoryStatus = "candidate" | "picked" | "dropped";
export type ContentSourceKind = "rss" | "hn";
export type ContentStory = {
  id: string;
  title: string;
  summary: string | null;
  script: string | null;
  source_urls: string[];
  status: ContentStoryStatus;
  origin: "feed" | "manual" | "external";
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
