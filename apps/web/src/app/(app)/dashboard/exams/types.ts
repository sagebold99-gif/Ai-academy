/** Shape of get_exam_attempt() / submit_exam(). The database decides what is revealed. */
export type AttemptQuestion = {
  id: string;
  prompt: string;
  multi: boolean;
  points: number;
  options: { id: string; text: string }[];
  selected: string[];
  correct: boolean | null;
  correct_option_ids: string[] | null;
  explanation: string | null;
};

export type AttemptView = {
  attempt_id: string;
  exam_id: string;
  course_id: string;
  exam_title: string;
  attempt_no: number;
  max_attempts: number;
  status: "in_progress" | "submitted" | "timed_out";
  mine: boolean;
  started_at: string;
  deadline_at: string;
  submitted_at: string | null;
  server_now: string;
  pass_pct: number;
  score: number | null;
  max_score: number | null;
  passed: boolean | null;
  reveal: boolean;
  questions: AttemptQuestion[];
};
