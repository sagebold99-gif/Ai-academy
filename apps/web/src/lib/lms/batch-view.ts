// Student batches: what the database answers and how the pages say it. Pure and client-safe, tested in
// tests/batches.test.ts. Reads go through src/lib/lms/batches.ts; docs/student-batches.md.
import { pct } from "@/lib/lms/format";
import { formatDay } from "@/lib/locale";

export type Batch = {
  id: string;
  name: string;
  course_id: string;
  course_title: string;
  course_slug: string;
  course_published: boolean;
  /** Dates in India (IST), "YYYY-MM-DD", both included. */
  starts_on: string;
  ends_on: string | null;
  timing: string | null;
  seats: number | null;
  instructor_id: string | null;
  instructor_name: string | null;
  students: number;
  finished: number;
  /** Opened a lesson in the last 7 days. */
  active_7d: number;
  /** Finished lessons of all the batch's students together. */
  lessons_done: number;
  /** Lessons in the course, for one student. */
  lessons_total: number;
  /** Live classes that aren't cancelled, and how many of them are over. */
  classes: number;
  classes_over: number;
  /** Every live class of the batch, cancelled ones too. */
  class_ids: string[];
  next_class: { id: string; title: string; starts_at: string } | null;
};
export type BatchMember = {
  user_id: string;
  name: string | null;
  email: string;
  suspended: boolean;
  tier: "self_paced" | "cohort";
  added_at: string;
  finished_at: string | null;
  lessons_done: number;
  last_active_at: string | null;
};
export type BatchClass = {
  id: string;
  title: string;
  starts_at: string;
  duration_minutes: number;
  status: "scheduled" | "cancelled";
  recording_url: string | null;
};
export type BatchDetail = Batch & { can_edit_course: boolean; members: BatchMember[]; class_list: BatchClass[] };
export type MyBatch = Pick<Batch, "name" | "starts_on" | "ends_on" | "timing" | "instructor_name">;
export type BatchOptions = {
  courses: { id: string; title: string; published: boolean; unplaced: number; unplaced_cohort: number }[];
  instructors: { id: string; name: string; email: string }[];
};
export type BatchCandidate = { user_id: string; name: string | null; email: string; tier: "self_paced" | "cohort"; batch_name: string | null };

export type BatchState = "running" | "upcoming" | "finished";
export const STATE_LABEL: Record<BatchState, string> = { running: "Running", upcoming: "Starting soon", finished: "Finished" };
export const TIER_LABEL = { cohort: "Live cohort", self_paced: "Self-paced" } as const;

/** Where a batch is on `today` ("YYYY-MM-DD" in IST). With no end date it keeps running. */
export function batchState(b: Pick<Batch, "starts_on" | "ends_on">, today: string): BatchState {
  if (b.starts_on > today) return "upcoming";
  return b.ends_on !== null && b.ends_on < today ? "finished" : "running";
}

/** The batches under their state, running first. Upcoming ones start with the nearest; the others with the newest. */
export function groupBatches(batches: Batch[], today: string): { state: BatchState; batches: Batch[] }[] {
  return (["running", "upcoming", "finished"] as const)
    .map((state) => ({
      state,
      batches: batches
        .filter((b) => batchState(b, today) === state)
        .sort((a, b) => (state === "upcoming" ? a.starts_on.localeCompare(b.starts_on) : b.starts_on.localeCompare(a.starts_on)) || a.name.localeCompare(b.name)),
    }))
    .filter((g) => g.batches.length > 0);
}

export function batchDates(b: Pick<Batch, "starts_on" | "ends_on">): string {
  return b.ends_on ? `${formatDay(b.starts_on)} to ${formatDay(b.ends_on)}` : `From ${formatDay(b.starts_on)}`;
}

/** How much of the course the whole batch has finished, 0 to 100. Null when there is nothing to measure yet. */
export function batchPct(b: Pick<Batch, "students" | "lessons_done" | "lessons_total">): number | null {
  const all = b.students * b.lessons_total;
  return all > 0 ? pct(b.lessons_done, all) : null;
}

/** The plain-text details of a batch, only those it has. The next class is added by the page, which shows its time. */
export function batchDetails(b: Batch, state: BatchState): { label: string; value: string }[] {
  const of = (n: number) => `${n} of ${b.students}`;
  return [
    { label: "Students", value: b.seats === null ? String(b.students) : `${b.students} of ${b.seats} seats` },
    ...(b.students > 0 && state === "running" ? [{ label: "Active in 7 days", value: of(b.active_7d) }] : []),
    ...(b.students > 0 && (state === "finished" || b.finished > 0) ? [{ label: "Finished the course", value: of(b.finished) }] : []),
    { label: "Dates", value: batchDates(b) },
    ...(b.timing ? [{ label: "Timing", value: b.timing }] : []),
    ...(b.instructor_name ? [{ label: "Instructor", value: b.instructor_name }] : []),
    ...(b.classes > 0 ? [{ label: "Live classes", value: `${b.classes_over} of ${b.classes} over` }] : []),
  ];
}

/** What a batch that isn't over still lacks: "No instructor or live classes yet." Null when it has everything. */
export function batchGaps(b: Batch, state: BatchState): string | null {
  if (state === "finished") return null;
  const gaps = [
    ...(b.instructor_id === null ? ["instructor"] : []),
    ...(b.students === 0 ? ["students"] : []),
    ...(b.classes === 0 ? ["live classes"] : []),
  ];
  if (gaps.length === 0) return null;
  const last = gaps.pop()!;
  return `No ${gaps.length > 0 ? `${gaps.join(", ")} or ${last}` : last} yet.`;
}

/** The batch a class belongs to, by class id. */
export function batchByClass(batches: Batch[]): Map<string, Batch> {
  return new Map(batches.flatMap((b) => b.class_ids.map((id) => [id, b] as const)));
}
