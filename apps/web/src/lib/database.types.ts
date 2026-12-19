import type { BrandFactKind, BrandPlatform, BrandPostKind } from "@academy/shared/brand";
// Hand-written to match supabase/migrations/*phase1*. Replace with
// `supabase gen types typescript --linked > src/lib/database.types.ts` once the project is linked.
import type { AppRole } from "@academy/shared/roles";
export type { AppRole };
type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  phone_e164: string | null;
  headline: string | null;
  bio: string | null;
  state_code: string | null;
  gstin: string | null;
  is_suspended: boolean;
  suspended_at: string | null;
  created_at: string;
  updated_at: string;
};
type UserRoleRow = { user_id: string; role: AppRole; granted_by: string | null; granted_at: string };
type AuditRow = {
  id: number;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before: Json | null;
  after: Json | null;
  metadata: Json;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: never;
        Update: Partial<Pick<ProfileRow, "full_name" | "avatar_url" | "phone_e164" | "headline" | "bio" | "state_code" | "gstin">>;
        Relationships: [];
      };
      user_roles: {
        Row: UserRoleRow;
        Insert: never;
        Update: never;
        Relationships: [
          { foreignKeyName: "user_roles_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ];
      };
      audit_log: { Row: AuditRow; Insert: never; Update: never; Relationships: [] };
    };
    Views: { [_ in never]: never };
    Functions: {
      has_role: { Args: { _role: AppRole; _uid?: string }; Returns: boolean };
      current_user_roles: { Args: Record<string, never>; Returns: AppRole[] };
      admin_set_role: { Args: { _target: string; _role: AppRole; _grant: boolean }; Returns: undefined };
      admin_set_suspended: { Args: { _target: string; _suspended: boolean; _reason?: string }; Returns: undefined };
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
    Enums: { app_role: AppRole };
    CompositeTypes: { [_ in never]: never };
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

export type Profile = ProfileRow;
export type AuditEntry = AuditRow;
