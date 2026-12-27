import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BatchClasses, BatchHeader, BatchStudents } from "@/components/batches/batch-parts";
import { requireRole } from "@/lib/auth/dal";
import { istDay } from "@/lib/campaign-format";
import { getBatch } from "@/lib/lms/batches";
import { nowMs } from "@/lib/lms/live";

export const metadata: Metadata = { title: "Batch · Instructor" };

/** One batch for its instructor: its students to follow and its classes to run. Changing the batch is an admin's job. */
export default async function InstructorBatch({ params }: PageProps<"/instructor/batches/[id]">) {
  const { id } = await params;
  await requireRole(["instructor", "admin"], `/instructor/batches/${id}`);
  const batch = await getBatch(id);
  if (!batch) notFound();
  const now = nowMs();
  return (
    <>
      <Link href="/instructor/batches" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All batches
      </Link>
      <BatchHeader batch={batch} today={istDay(now)} />
      <BatchClasses batch={batch} now={now} />
      <BatchStudents batch={batch} />
    </>
  );
}
