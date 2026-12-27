import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BatchClasses, BatchesNotReady, BatchHeader, BatchStudents } from "@/components/batches/batch-parts";
import { Panel } from "@/components/ui/panel";
import { requireRole } from "@/lib/auth/dal";
import { istDay } from "@/lib/campaign-format";
import { batchRpc, getBatch, getBatches } from "@/lib/lms/batches";
import { nowMs } from "@/lib/lms/live";
import { AddStudentsForm, BatchForm, DeleteBatchButton, RemoveStudentButton } from "../forms";

export const metadata: Metadata = { title: "Batch · Student batches" };

export default async function AdminBatch({ params }: PageProps<"/admin/batches/[id]">) {
  const { id } = await params;
  await requireRole(["admin"], `/admin/batches/${id}`);
  const batch = await getBatch(id);
  if (!batch) {
    if ((await getBatches()) === null) return <BatchesNotReady />;
    notFound();
  }
  const [{ data: candidates, error: candidatesError }, { data: options, error: optionsError }] = await Promise.all([
    batchRpc("admin_batch_candidates", { _batch_id: batch.id }),
    batchRpc("admin_batch_options", {}),
  ]);
  if (candidatesError || optionsError || !options) throw new Error("Failed to load the batch");
  const now = nowMs();

  return (
    <>
      <Link href="/admin/batches" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All batches
      </Link>
      <BatchHeader batch={batch} today={istDay(now)} />

      <BatchStudents batch={batch} remove={(userId, name) => <RemoveStudentButton batchId={batch.id} userId={userId} name={name} />} />
      <Panel title="Add students" hint="Anyone enrolled in this course. A student in another batch of it moves here.">
        {(candidates ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Everyone enrolled in this course is already in this batch. New students show here once they enrol.</p>
        ) : (
          <AddStudentsForm batchId={batch.id} candidates={candidates ?? []} />
        )}
      </Panel>

      <BatchClasses batch={batch} now={now} />

      <Panel title="Change the batch's details" hint="Name, dates, timing, seats and instructor.">
        <div className="flex flex-col gap-6">
          <BatchForm batch={batch} options={options} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-sm text-muted-foreground">
              {batch.class_list.length > 0 ? "To delete this batch, delete its live classes first." : "Deleting a batch leaves its students in the course."}
            </p>
            {batch.class_list.length === 0 && <DeleteBatchButton id={batch.id} name={batch.name} />}
          </div>
        </div>
      </Panel>
    </>
  );
}
