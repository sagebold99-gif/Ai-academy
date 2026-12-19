/** Shape of my_course_score(). Worked out in the database (compute_course_score). */
export type CourseScore = {
  course_id: string;
  weights: { quizzes: number; assignments: number; exams: number };
  pass_pct: number;
  require_all_lessons: boolean;
  require_exams_passed: boolean;
  certificates_enabled: boolean;
  lessons_done: number;
  lessons_total: number;
  quizzes: { count: number; pct: number | null };
  assignments: { count: number; pct: number | null; points: number; max_points: number };
  exams: { count: number; pct: number | null; not_passed: number };
  graded: boolean;
  overall_pct: number;
  eligible: boolean;
  reasons: string[];
  certificate: { code: string; issued_at: string; score_pct: number; revoked: boolean } | null;
};

/** Public certificate as returned by verify_certificate(). */
export type VerifiedCertificate = {
  code: string;
  recipient_name: string;
  course_title: string;
  course_slug: string | null;
  instructor_name: string | null;
  score_pct: number;
  issued_at: string;
  revoked: boolean;
  revoked_at: string | null;
};

/** Shape of course_leaderboard(). Only learners who chose to be shown are listed, by short name. */
export type Leaderboard = {
  enabled: boolean;
  graded: boolean;
  opted_in: boolean;
  total: number;
  rows: { rank: number; name: string; pct: number; certified: boolean; me: boolean }[];
  /** The caller's own standing; null for an editor who isn't enrolled. rank is null with a 0% score. */
  me: { pct: number; shown: boolean; rank: number | null } | null;
};
