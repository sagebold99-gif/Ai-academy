// Generated: supabase gen types typescript --local > apps/web/src/lib/database.generated.ts (do not edit)

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      assignment_submissions: {
        Row: {
          assignment_id: string;
          body_text: string | null;
          course_id: string;
          feedback: string | null;
          graded_at: string | null;
          graded_by: string | null;
          id: string;
          is_late: boolean;
          link_url: string | null;
          points: number | null;
          revision: number;
          status: "submitted" | "graded" | "returned";
          submitted_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          assignment_id: string;
          body_text?: string | null;
          course_id: string;
          feedback?: string | null;
          graded_at?: string | null;
          graded_by?: string | null;
          id?: string;
          is_late?: boolean;
          link_url?: string | null;
          points?: number | null;
          revision?: number;
          status?: "submitted" | "graded" | "returned";
          submitted_at?: string;
          user_id: string;
        };
        Update: {
          assignment_id?: string;
          body_text?: string | null;
          course_id?: string;
          feedback?: string | null;
          graded_at?: string | null;
          graded_by?: string | null;
          id?: string;
          is_late?: boolean;
          link_url?: string | null;
          points?: number | null;
          revision?: number;
          status?: "submitted" | "graded" | "returned";
          submitted_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assignment_submissions_assignment_id_fkey";
            columns: ["assignment_id"];
            isOneToOne: false;
            referencedRelation: "assignments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_submissions_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_submissions_graded_by_fkey";
            columns: ["graded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignment_submissions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      assignments: {
        Row: {
          course_id: string;
          created_at: string;
          due_at: string | null;
          id: string;
          instructions_md: string | null;
          lesson_id: string | null;
          max_points: number;
          status: Database["public"]["Enums"]["content_status"];
          submission_kind: "text" | "link" | "text_or_link";
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          created_at?: string;
          due_at?: string | null;
          id?: string;
          instructions_md?: string | null;
          lesson_id?: string | null;
          max_points?: number;
          status?: Database["public"]["Enums"]["content_status"];
          submission_kind?: "text" | "link" | "text_or_link";
          title: string;
          updated_at?: string;
        };
        Update: {
          course_id?: string;
          created_at?: string;
          due_at?: string | null;
          id?: string;
          instructions_md?: string | null;
          lesson_id?: string | null;
          max_points?: number;
          status?: Database["public"]["Enums"]["content_status"];
          submission_kind?: "text" | "link" | "text_or_link";
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assignments_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assignments_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          after: Json | null;
          before: Json | null;
          chain_seq: number | null;
          created_at: string;
          entity_id: string | null;
          entity_type: string;
          id: number;
          metadata: NonNullable<Json>;
          prev_hash: string | null;
          row_hash: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          after?: Json | null;
          before?: Json | null;
          created_at?: string;
          entity_id?: string | null;
          entity_type: string;
          id?: never;
          metadata?: NonNullable<Json>;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          after?: Json | null;
          before?: Json | null;
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string;
          id?: never;
          metadata?: NonNullable<Json>;
        };
        Relationships: [];
      };
      certificates: {
        Row: {
          code: string;
          course_id: string;
          course_title: string;
          id: string;
          instructor_name: string | null;
          issued_at: string;
          recipient_name: string;
          revoked_at: string | null;
          revoked_by: string | null;
          revoked_reason: string | null;
          score_pct: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          course_id: string;
          course_title: string;
          id?: string;
          instructor_name?: string | null;
          issued_at?: string;
          recipient_name: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          revoked_reason?: string | null;
          score_pct: number;
          user_id: string;
        };
        Update: {
          code?: string;
          course_id?: string;
          course_title?: string;
          id?: string;
          instructor_name?: string | null;
          issued_at?: string;
          recipient_name?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          revoked_reason?: string | null;
          score_pct?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      course_grading: {
        Row: {
          certificates_enabled: boolean;
          course_id: string;
          leaderboard_enabled: boolean;
          pass_pct: number;
          require_all_lessons: boolean;
          require_exams_passed: boolean;
          updated_at: string;
          updated_by: string | null;
          weight_assignments: number;
          weight_exams: number;
          weight_quizzes: number;
        };
        ComputedFields: never;
        Insert: {
          certificates_enabled?: boolean;
          course_id: string;
          leaderboard_enabled?: boolean;
          pass_pct?: number;
          require_all_lessons?: boolean;
          require_exams_passed?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          weight_assignments?: number;
          weight_exams?: number;
          weight_quizzes?: number;
        };
        Update: {
          certificates_enabled?: boolean;
          course_id?: string;
          leaderboard_enabled?: boolean;
          pass_pct?: number;
          require_all_lessons?: boolean;
          require_exams_passed?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          weight_assignments?: number;
          weight_exams?: number;
          weight_quizzes?: number;
        };
        Relationships: [];
      };
      course_modules: {
        Row: {
          course_id: string;
          id: string;
          position: number;
          summary: string | null;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          id?: string;
          position?: number; // trigger defaults to max+1
          summary?: string | null;
          title: string;
        };
        Update: {
          course_id?: string;
          id?: string;
          position?: number;
          summary?: string | null;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "course_modules_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "course_stats";
            referencedColumns: ["course_id"];
          },
          {
            foreignKeyName: "course_modules_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
        ];
      };
      courses: {
        Row: {
          accent: string;
          created_at: string;
          description: string | null;
          id: string;
          instructor_id: string | null;
          instructor_name: string | null;
          level: Database["public"]["Enums"]["course_level"];
          outcomes: string[];
          price_paise: number;
          published_at: string | null;
          slug: string;
          status: Database["public"]["Enums"]["content_status"];
          subtitle: string | null;
          tags: string[];
          title: string;
          updated_at: string;
          cohort_details: string | null;
          cohort_price_paise: number | null;
          cohort_seats: number | null;
          cohort_starts_on: string | null;
        };
        ComputedFields: never;
        Insert: {
          accent?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          instructor_id?: string | null;
          instructor_name?: string | null;
          level?: Database["public"]["Enums"]["course_level"];
          outcomes?: string[];
          price_paise?: number;
          published_at?: string | null;
          slug: string;
          status?: Database["public"]["Enums"]["content_status"];
          subtitle?: string | null;
          tags?: string[];
          title: string;
          updated_at?: string;
          cohort_details?: string | null;
          cohort_price_paise?: number | null;
          cohort_seats?: number | null;
          cohort_starts_on?: string | null;
        };
        Update: {
          accent?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          instructor_id?: string | null;
          instructor_name?: string | null;
          level?: Database["public"]["Enums"]["course_level"];
          outcomes?: string[];
          price_paise?: number;
          published_at?: string | null;
          slug?: string;
          status?: Database["public"]["Enums"]["content_status"];
          subtitle?: string | null;
          tags?: string[];
          title?: string;
          updated_at?: string;
          cohort_details?: string | null;
          cohort_price_paise?: number | null;
          cohort_seats?: number | null;
          cohort_starts_on?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "courses_instructor_id_fkey";
            columns: ["instructor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      enrollments: {
        Row: {
          completed_at: string | null;
          course_id: string;
          enrolled_at: string;
          source: Database["public"]["Enums"]["enrollment_source"];
          user_id: string;
          tier: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          course_id: string;
          enrolled_at?: string;
          source: Database["public"]["Enums"]["enrollment_source"];
          user_id: string;
          tier?: string;
        };
        Update: {
          completed_at?: string | null;
          course_id?: string;
          enrolled_at?: string;
          source?: Database["public"]["Enums"]["enrollment_source"];
          user_id?: string;
          tier?: string;
        };
        Relationships: [
          {
            foreignKeyName: "enrollments_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "course_stats";
            referencedColumns: ["course_id"];
          },
          {
            foreignKeyName: "enrollments_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrollments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      exam_questions: {
        Row: {
          correct_option_ids: string[];
          exam_id: string;
          explanation: string | null;
          id: string;
          multi: boolean;
          options: Json;
          points: number;
          position: number;
          prompt: string;
        };
        ComputedFields: never;
        Insert: {
          correct_option_ids: string[];
          exam_id: string;
          explanation?: string | null;
          id?: string;
          multi?: boolean;
          options: Json;
          points?: number;
          position: number;
          prompt: string;
        };
        Update: {
          correct_option_ids?: string[];
          exam_id?: string;
          explanation?: string | null;
          id?: string;
          multi?: boolean;
          options?: Json;
          points?: number;
          position?: number;
          prompt?: string;
        };
        Relationships: [
          {
            foreignKeyName: "exam_questions_exam_id_fkey";
            columns: ["exam_id"];
            isOneToOne: false;
            referencedRelation: "exams";
            referencedColumns: ["id"];
          },
        ];
      };
      exams: {
        Row: {
          closes_at: string | null;
          course_id: string;
          created_at: string;
          created_by: string | null;
          duration_minutes: number;
          id: string;
          instructions_md: string | null;
          max_attempts: number;
          opens_at: string | null;
          pass_pct: number;
          questions_per_attempt: number | null;
          show_answers: "never" | "after_submit" | "after_close";
          shuffle_options: boolean;
          shuffle_questions: boolean;
          status: Database["public"]["Enums"]["content_status"];
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          closes_at?: string | null;
          course_id: string;
          created_at?: string;
          created_by?: string | null;
          duration_minutes?: number;
          id?: string;
          instructions_md?: string | null;
          max_attempts?: number;
          opens_at?: string | null;
          pass_pct?: number;
          questions_per_attempt?: number | null;
          show_answers?: "never" | "after_submit" | "after_close";
          shuffle_options?: boolean;
          shuffle_questions?: boolean;
          status?: Database["public"]["Enums"]["content_status"];
          title: string;
          updated_at?: string;
        };
        Update: {
          closes_at?: string | null;
          course_id?: string;
          created_at?: string;
          created_by?: string | null;
          duration_minutes?: number;
          id?: string;
          instructions_md?: string | null;
          max_attempts?: number;
          opens_at?: string | null;
          pass_pct?: number;
          questions_per_attempt?: number | null;
          show_answers?: "never" | "after_submit" | "after_close";
          shuffle_options?: boolean;
          shuffle_questions?: boolean;
          status?: Database["public"]["Enums"]["content_status"];
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "exams_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exams_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      learning_path_courses: {
        Row: {
          course_id: string;
          path_id: string;
          position: number;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          path_id: string;
          position: number;
        };
        Update: {
          course_id?: string;
          path_id?: string;
          position?: number;
        };
        Relationships: [
          {
            foreignKeyName: "learning_path_courses_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "course_stats";
            referencedColumns: ["course_id"];
          },
          {
            foreignKeyName: "learning_path_courses_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "learning_path_courses_path_id_fkey";
            columns: ["path_id"];
            isOneToOne: false;
            referencedRelation: "learning_paths";
            referencedColumns: ["id"];
          },
        ];
      };
      learning_paths: {
        Row: {
          accent: string;
          created_at: string;
          description: string | null;
          id: string;
          level: Database["public"]["Enums"]["course_level"];
          outcomes: string[];
          position: number;
          slug: string;
          status: Database["public"]["Enums"]["content_status"];
          subtitle: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accent?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          level?: Database["public"]["Enums"]["course_level"];
          outcomes?: string[];
          position?: number;
          slug: string;
          status?: Database["public"]["Enums"]["content_status"];
          subtitle?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          accent?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          level?: Database["public"]["Enums"]["course_level"];
          outcomes?: string[];
          position?: number;
          slug?: string;
          status?: Database["public"]["Enums"]["content_status"];
          subtitle?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      lesson_content: {
        Row: {
          body_md: string | null;
          lesson_id: string;
          resources: NonNullable<Json>;
          updated_at: string;
          video_provider: string | null;
          video_ref: string | null;
        };
        ComputedFields: never;
        Insert: {
          body_md?: string | null;
          lesson_id: string;
          resources?: NonNullable<Json>;
          updated_at?: string;
          video_provider?: string | null;
          video_ref?: string | null;
        };
        Update: {
          body_md?: string | null;
          lesson_id?: string;
          resources?: NonNullable<Json>;
          updated_at?: string;
          video_provider?: string | null;
          video_ref?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_content_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: true;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      lesson_progress: {
        Row: {
          completed_at: string | null;
          course_id: string;
          last_position_seconds: number | null;
          last_viewed_at: string;
          lesson_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          course_id: string;
          last_position_seconds?: number | null;
          last_viewed_at?: string;
          lesson_id: string;
          user_id: string;
        };
        Update: {
          completed_at?: string | null;
          course_id?: string;
          last_position_seconds?: number | null;
          last_viewed_at?: string;
          lesson_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_progress_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "course_stats";
            referencedColumns: ["course_id"];
          },
          {
            foreignKeyName: "lesson_progress_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_progress_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lessons: {
        Row: {
          course_id: string;
          created_at: string;
          duration_minutes: number;
          id: string;
          is_preview: boolean;
          kind: Database["public"]["Enums"]["lesson_kind"];
          module_id: string;
          pass_pct: number;
          position: number;
          slug: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          created_at?: string;
          duration_minutes?: number;
          id?: string;
          is_preview?: boolean;
          kind: Database["public"]["Enums"]["lesson_kind"];
          module_id: string;
          pass_pct?: number;
          position?: number; // trigger defaults to max+1
          slug: string;
          title: string;
        };
        Update: {
          course_id?: string;
          created_at?: string;
          duration_minutes?: number;
          id?: string;
          is_preview?: boolean;
          kind?: Database["public"]["Enums"]["lesson_kind"];
          module_id?: string;
          pass_pct?: number;
          position?: number;
          slug?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lessons_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "course_stats";
            referencedColumns: ["course_id"];
          },
          {
            foreignKeyName: "lessons_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lessons_module_id_fkey";
            columns: ["module_id"];
            isOneToOne: false;
            referencedRelation: "course_modules";
            referencedColumns: ["id"];
          },
        ];
      };
      live_session_materials: {
        Row: {
          id: string;
          session_id: string;
          course_id: string;
          kind: "deck" | "notebook" | "notes" | "link";
          title: string;
          url: string | null;
          storage_path: string | null;
          file_name: string | null;
          mime_type: string | null;
          size_bytes: number | null;
          audience: "learners" | "instructor";
          position: number;
          created_by: string | null;
          created_at: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          session_id: string;
          course_id?: string;
          kind: "deck" | "notebook" | "notes" | "link";
          title: string;
          url?: string | null;
          storage_path?: string | null;
          file_name?: string | null;
          mime_type?: string | null;
          size_bytes?: number | null;
          audience?: "learners" | "instructor";
          position?: number;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          title?: string;
          audience?: "learners" | "instructor";
          position?: number;
        };
        Relationships: [
          {
            foreignKeyName: "live_session_materials_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "live_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      live_sessions: {
        Row: {
          course_id: string;
          created_at: string;
          created_by: string | null;
          description: string | null;
          duration_minutes: number;
          id: string;
          join_url: string;
          provider: "google_meet" | "zoom" | "youtube_live" | "jitsi" | "other";
          recording_url: string | null;
          starts_at: string;
          status: "scheduled" | "cancelled";
          title: string;
          updated_at: string;
          audience: string;
          batch_id: string | null;
          topic: string | null;
          speaker_notes_md: string | null;
          learner_notes_md: string | null;
          starter_code: string | null;
        };
        ComputedFields: never;
        Insert: {
          course_id: string;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          duration_minutes?: number;
          id?: string;
          join_url: string;
          provider?: "google_meet" | "zoom" | "youtube_live" | "jitsi" | "other";
          recording_url?: string | null;
          starts_at: string;
          status?: "scheduled" | "cancelled";
          title: string;
          updated_at?: string;
          audience?: string;
          batch_id?: string | null;
          topic?: string | null;
          speaker_notes_md?: string | null;
          learner_notes_md?: string | null;
          starter_code?: string | null;
        };
        Update: {
          course_id?: string;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          duration_minutes?: number;
          id?: string;
          join_url?: string;
          provider?: "google_meet" | "zoom" | "youtube_live" | "jitsi" | "other";
          recording_url?: string | null;
          starts_at?: string;
          status?: "scheduled" | "cancelled";
          title?: string;
          updated_at?: string;
          audience?: string;
          batch_id?: string | null;
          topic?: string | null;
          speaker_notes_md?: string | null;
          learner_notes_md?: string | null;
          starter_code?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "live_sessions_course_id_fkey";
            columns: ["course_id"];
            isOneToOne: false;
            referencedRelation: "courses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "live_sessions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          bio: string | null;
          created_at: string;
          email: string;
          full_name: string | null;
          gstin: string | null;
          headline: string | null;
          id: string;
          is_suspended: boolean;
          phone_e164: string | null;
          show_on_leaderboards: boolean;
          state_code: string | null;
          suspended_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          bio?: string | null;
          created_at?: string;
          email: string;
          full_name?: string | null;
          gstin?: string | null;
          headline?: string | null;
          id: string;
          is_suspended?: boolean;
          phone_e164?: string | null;
          show_on_leaderboards?: boolean;
          state_code?: string | null;
          suspended_at?: string | null;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          bio?: string | null;
          created_at?: string;
          email?: string;
          full_name?: string | null;
          gstin?: string | null;
          headline?: string | null;
          id?: string;
          is_suspended?: boolean;
          phone_e164?: string | null;
          show_on_leaderboards?: boolean;
          state_code?: string | null;
          suspended_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      quiz_attempts: {
        Row: {
          answers: NonNullable<Json>;
          created_at: string;
          id: string;
          idempotency_key: string;
          lesson_id: string;
          max_score: number;
          passed: boolean;
          results: NonNullable<Json>;
          score: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          answers: NonNullable<Json>;
          created_at?: string;
          id?: string;
          idempotency_key: string;
          lesson_id: string;
          max_score: number;
          passed: boolean;
          results: NonNullable<Json>;
          score: number;
          user_id: string;
        };
        Update: {
          answers?: NonNullable<Json>;
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          lesson_id?: string;
          max_score?: number;
          passed?: boolean;
          results?: NonNullable<Json>;
          score?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quiz_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      quiz_questions: {
        Row: {
          correct_option_ids: string[];
          explanation: string | null;
          id: string;
          lesson_id: string;
          multi: boolean;
          options: NonNullable<Json>;
          position: number;
          prompt: string;
        };
        ComputedFields: never;
        Insert: {
          correct_option_ids: string[];
          explanation?: string | null;
          id?: string;
          lesson_id: string;
          multi?: boolean;
          options: NonNullable<Json>;
          position: number;
          prompt: string;
        };
        Update: {
          correct_option_ids?: string[];
          explanation?: string | null;
          id?: string;
          lesson_id?: string;
          multi?: boolean;
          options?: NonNullable<Json>;
          position?: number;
          prompt?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quiz_questions_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          granted_at: string;
          granted_by: string | null;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          granted_at?: string;
          granted_by?: string | null;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          granted_at?: string;
          granted_by?: string | null;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_roles_granted_by_fkey";
            columns: ["granted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      course_stats: {
        Row: {
          course_id: string;
          lesson_count: number;
          module_count: number;
          total_minutes: number;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      admin_affiliates: {
        Args: Record<PropertyKey, never>;
        Returns: {
          affiliate_id: string;
          available_paise: number;
          code: string | null;
          commission_pct: number | null;
          email: string;
          full_name: string | null;
          is_active: boolean;
          paid_paise: number;
          sales: number;
          signups: number;
          upi_id: string | null;
        }[];
      };
      admin_decide_payout: {
        Args: { _payout_id: string; _decision: string; _reference?: string | null; _note?: string | null };
        Returns: undefined;
      };
      admin_payouts: {
        Args: { _status?: string | null };
        Returns: {
          affiliate_id: string;
          amount_paise: number;
          commission_count: number;
          decided_at: string | null;
          email: string;
          full_name: string | null;
          id: string;
          note: string | null;
          paid_at: string | null;
          reference: string | null;
          requested_at: string;
          status: string;
          upi_id: string;
        }[];
      };
      admin_referral_settings: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_save_referral_settings: {
        Args: { _commission_pct: number; _hold_days: number; _attribution_days: number; _min_payout_paise: number };
        Returns: undefined;
      };
      admin_update_referral_code: {
        Args: { _affiliate_id: string; _is_active: boolean; _commission_pct?: number | null };
        Returns: undefined;
      };
      affiliate_summary: { Args: Record<PropertyKey, never>; Returns: Json };
      claim_referral: { Args: { _code: string }; Returns: boolean };
      request_payout: { Args: Record<PropertyKey, never>; Returns: string };
      set_payout_upi: { Args: { _upi_id: string }; Returns: undefined };
      quote_order: { Args: { _course_id: string; _coupon_code?: string | null }; Returns: Json };
      paid_checkout_open: { Args: Record<PropertyKey, never>; Returns: boolean };
      create_order: { Args: { _course_id: string; _coupon_code?: string | null }; Returns: Json };
      cancel_order: { Args: { _order_id: string }; Returns: undefined };
      get_order: { Args: { _order_id: string }; Returns: Json };
      my_orders: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          course_title: string;
          course_slug: string | null;
          total_paise: number;
          status: string;
          expired: boolean;
          created_at: string;
          paid_at: string | null;
          invoice_number: string | null;
        }[];
      };
      get_billing_document: { Args: { _number: string }; Returns: Json };
      record_payment_event: {
        Args: { _provider: string; _event_id: string; _event_type: string; _order_id?: string | null; _payload?: Json };
        Returns: boolean;
      };
      set_order_provider_ref: { Args: { _order_id: string; _provider: string; _provider_order_id: string }; Returns: undefined };
      capture_order_payment: {
        Args: { _order_id: string; _provider: string; _payment_id: string; _amount_paise: number };
        Returns: string;
      };
      mark_order_refunded: { Args: { _order_id: string; _reason: string }; Returns: string };
      mark_order_refunded_by_payment: { Args: { _provider: string; _payment_id: string; _reason: string }; Returns: string };
      check_rate_limit: { Args: { _bucket: string; _max: number; _window_seconds: number }; Returns: boolean };
      purge_rate_limits: { Args: Record<PropertyKey, never>; Returns: number };
      admin_record_manual_payment: { Args: { _order_id: string; _reference: string }; Returns: string };
      admin_refund_order: { Args: { _order_id: string; _reason: string }; Returns: string };
      admin_orders: {
        Args: { _status?: string | null; _limit?: number };
        Returns: {
          id: string;
          buyer_name: string;
          buyer_email: string;
          course_title: string;
          total_paise: number;
          coupon_code: string | null;
          status: string;
          expired: boolean;
          provider: string | null;
          provider_payment_id: string | null;
          created_at: string;
          paid_at: string | null;
          invoice_number: string | null;
          credit_note_number: string | null;
        }[];
      };
      admin_billing_settings: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_save_billing_settings: {
        Args: {
          _seller_name: string;
          _seller_gstin: string | null;
          _seller_state_code: string | null;
          _seller_address: string | null;
          _gst_rate: number;
          _order_ttl_minutes: number;
        };
        Returns: undefined;
      };
      admin_coupons: {
        Args: Record<PropertyKey, never>;
        Returns: {
          code: string;
          kind: string;
          value: number;
          course_id: string | null;
          course_title: string | null;
          max_redemptions: number | null;
          used: number;
          valid_from: string | null;
          valid_until: string | null;
          is_active: boolean;
          note: string | null;
          created_at: string;
        }[];
      };
      admin_save_coupon: {
        Args: {
          _code: string;
          _kind: string;
          _value: number;
          _course_id: string | null;
          _max_redemptions: number | null;
          _valid_from: string | null;
          _valid_until: string | null;
          _is_active: boolean;
          _note: string | null;
        };
        Returns: undefined;
      };
      admin_set_certificate_revoked: {
        Args: { _certificate_id: string; _reason?: string; _revoked: boolean };
        Returns: undefined;
      };
      admin_set_role: {
        Args: { _grant: boolean; _role: Database["public"]["Enums"]["app_role"]; _target: string };
        Returns: undefined;
      };
      admin_set_suspended: {
        Args: { _reason?: string; _suspended: boolean; _target: string };
        Returns: undefined;
      };
      can_access_lesson: { Args: { _lesson_id: string; _uid?: string }; Returns: boolean };
      can_edit_course: { Args: { _course_id: string; _uid?: string }; Returns: boolean };
      can_edit_exam: { Args: { _exam_id: string; _uid?: string }; Returns: boolean };
      can_edit_lesson: { Args: { _lesson_id: string; _uid?: string }; Returns: boolean };
      can_restructure_course: { Args: { _course_id: string; _uid?: string }; Returns: boolean };
      claim_certificate: { Args: { _course_id: string }; Returns: Json };
      course_has_enrollments: { Args: { _course_id: string }; Returns: boolean };
      current_user_roles: {
        Args: Record<PropertyKey, never>;
        Returns: Database["public"]["Enums"]["app_role"][];
      };
      custom_access_token_hook: { Args: { event: Json }; Returns: Json };
      enroll_free: { Args: { _course_id: string }; Returns: boolean };
      enroll_path_free: { Args: { _path_id: string }; Returns: number };
      exam_has_attempts: { Args: { _exam_id: string }; Returns: boolean };
      get_exam_attempt: { Args: { _attempt_id: string }; Returns: Json };
      grade_submission: {
        Args: { _feedback: string; _points: number; _return_for_revision?: boolean; _submission_id: string };
        Returns: undefined;
      };
      has_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"]; _uid?: string };
        Returns: boolean;
      };
      is_enrolled: { Args: { _course_id: string; _uid?: string }; Returns: boolean };
      is_staff: { Args: { _uid?: string }; Returns: boolean };
      learner_course_exams: {
        Args: { _course_id: string };
        Returns: {
          attempts_used: number;
          best_pct: number | null;
          closes_at: string | null;
          duration_minutes: number;
          id: string;
          instructions_md: string | null;
          last_attempt_id: string | null;
          max_attempts: number;
          open_attempt_id: string | null;
          opens_at: string | null;
          pass_pct: number;
          passed: boolean;
          question_count: number;
          status: Database["public"]["Enums"]["content_status"];
          title: string;
        }[];
      };
      live_session_links: { Args: { _session_id: string }; Returns: Json };
      live_class_room: { Args: { _session_id: string }; Returns: Json };
      can_view_live_class: { Args: { _session_id: string; _uid?: string }; Returns: boolean };
      my_certificates: {
        Args: Record<PropertyKey, never>;
        Returns: {
          code: string;
          course_id: string;
          course_slug: string | null;
          course_title: string;
          issued_at: string;
          recipient_name: string;
          revoked: boolean;
          score_pct: number;
        }[];
      };
      my_course_score: { Args: { _course_id: string }; Returns: Json };
      course_leaderboard: { Args: { _course_id: string; _limit?: number }; Returns: Json };
      set_leaderboard_opt_in: { Args: { _show: boolean }; Returns: boolean };
      staff_set_leaderboard: { Args: { _course_id: string; _enabled: boolean }; Returns: undefined };
      my_commissions: {
        Args: { _limit?: number };
        Returns: {
          amount_paise: number;
          available_at: string;
          commission_pct: number;
          course_title: string | null;
          created_at: string;
          id: string;
          in_payout: boolean;
          kind: string;
          sale_paise: number;
          status: string;
        }[];
      };
      my_payouts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          amount_paise: number;
          decided_at: string | null;
          id: string;
          note: string | null;
          paid_at: string | null;
          reference: string | null;
          requested_at: string;
          status: string;
          upi_id: string;
        }[];
      };
      recompute_course_completion: {
        Args: { _course_id: string; _uid: string };
        Returns: undefined;
      };
      record_lesson_view: {
        Args: { _lesson_id: string; _position_seconds?: number };
        Returns: undefined;
      };
      save_exam_answer: { Args: { _attempt_id: string; _option_ids: string[]; _question_id: string }; Returns: Json };
      set_lesson_complete: {
        Args: { _completed: boolean; _lesson_id: string };
        Returns: undefined;
      };
      staff_course_roster: {
        Args: { _course_id: string };
        Returns: {
          completed_at: string | null;
          email: string;
          enrolled_at: string;
          full_name: string | null;
          last_viewed_at: string | null;
          lessons_done: number;
          lessons_total: number;
          quizzes_passed: number;
          source: Database["public"]["Enums"]["enrollment_source"];
          submissions_pending: number;
          user_id: string;
        }[];
      };
      staff_course_scores: {
        Args: { _course_id: string };
        Returns: {
          assignment_pct: number | null;
          certificate_code: string | null;
          certificate_id: string | null;
          certificate_revoked: boolean;
          eligible: boolean;
          email: string;
          exam_pct: number | null;
          full_name: string | null;
          lessons_done: number;
          lessons_total: number;
          overall_pct: number;
          quiz_pct: number | null;
          user_id: string;
        }[];
      };
      staff_exam_results: {
        Args: { _exam_id: string };
        Returns: {
          attempts: number;
          best_pct: number | null;
          best_score: number | null;
          email: string;
          full_name: string | null;
          in_progress: boolean;
          last_attempt_id: string;
          last_submitted_at: string | null;
          max_score: number | null;
          passed: boolean;
          user_id: string;
        }[];
      };
      staff_get_exam: { Args: { _exam_id: string }; Returns: Json };
      staff_get_quiz: { Args: { _lesson_id: string }; Returns: Json };
      staff_reorder_lessons: { Args: { _lesson_ids: string[]; _module_id: string }; Returns: undefined };
      staff_reorder_modules: { Args: { _course_id: string; _module_ids: string[] }; Returns: undefined };
      staff_save_exam: { Args: { _exam_id: string; _questions: Json }; Returns: number };
      staff_save_quiz: { Args: { _lesson_id: string; _questions: Json }; Returns: number };
      staff_save_grading: {
        Args: {
          _certificates_enabled: boolean;
          _course_id: string;
          _pass_pct: number;
          _require_all_lessons: boolean;
          _require_exams_passed: boolean;
          _weight_assignments: number;
          _weight_exams: number;
          _weight_quizzes: number;
        };
        Returns: undefined;
      };
      staff_set_course_status: {
        Args: { _course_id: string; _status: Database["public"]["Enums"]["content_status"] };
        Returns: undefined;
      };
      start_exam: { Args: { _exam_id: string }; Returns: Json };
      submit_assignment: {
        Args: { _assignment_id: string; _body_text: string | null; _link_url: string | null };
        Returns: Json;
      };
      submit_exam: { Args: { _answers?: Json; _attempt_id: string }; Returns: Json };
      submit_quiz: {
        Args: { _answers: Json; _idempotency_key: string; _lesson_id: string };
        Returns: Json;
      };
      verify_certificate: { Args: { _code: string }; Returns: Json };
      write_audit: {
        Args: {
          _action: string;
          _after?: Json;
          _before?: Json;
          _entity_id: string;
          _entity_type: string;
          _metadata?: Json;
        };
        Returns: undefined;
      };
    };
    Enums: {
      app_role: "student" | "instructor" | "admin" | "affiliate";
      content_status: "draft" | "published" | "archived";
      course_level: "beginner" | "intermediate" | "advanced";
      enrollment_source: "free" | "purchase" | "admin" | "path";
      lesson_kind: "video" | "article" | "quiz" | "lab";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["student", "instructor", "admin", "affiliate"],
      content_status: ["draft", "published", "archived"],
      course_level: ["beginner", "intermediate", "advanced"],
      enrollment_source: ["free", "purchase", "admin", "path"],
      lesson_kind: ["video", "article", "quiz", "lab"],
    },
  },
} as const;
