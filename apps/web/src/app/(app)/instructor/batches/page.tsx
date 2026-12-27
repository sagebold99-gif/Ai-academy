import type { Metadata } from "next";
import { BatchesNotReady, BatchOverview } from "@/components/batches/batch-parts";
import { requireRole } from "@/lib/auth/dal";
import { istDay } from "@/lib/campaign-format";
import { getBatches } from "@/lib/lms/batches";
import { nowMs } from "@/lib/lms/live";

export const metadata: Metadata = { title: "My batches · Instructor" };

export default async function InstructorBatches() {
  const user = await requireRole(["instructor", "admin"], "/instructor/batches");
  const isAdmin = user.roles.includes("admin");
  const batches = await getBatches();
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{isAdmin ? "All batches" : "My batches"}</h1>
        <p className="text-sm text-muted-foreground">
          {isAdmin
            ? "What an instructor sees for their own batches. You create batches and move students in Admin > Student batches."
            : "The batches you teach, with their students and live classes. An admin creates batches and moves students."}
        </p>
      </div>
      {batches === null ? <BatchesNotReady /> : batches.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {isAdmin ? "No batches yet." : "You have no batches yet. They show here once an admin makes you a batch's instructor."}
        </p>
      ) : (
        <BatchOverview batches={batches} today={istDay(nowMs())} base="/instructor/batches" />
      )}
    </>
  );
}
