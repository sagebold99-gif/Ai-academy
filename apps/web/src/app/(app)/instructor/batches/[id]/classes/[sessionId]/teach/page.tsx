import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeachClass } from "@/components/live/teach-class";
import { requireRole } from "@/lib/auth/dal";
import { getBatch } from "@/lib/lms/batches";

export const metadata: Metadata = { title: "Teach · Batch" };

export default async function TeachBatchClass({ params }: PageProps<"/instructor/batches/[id]/classes/[sessionId]/teach">) {
  const { id, sessionId } = await params;
  await requireRole(["instructor", "admin"], `/instructor/batches/${id}/classes/${sessionId}/teach`);
  const batch = await getBatch(id);
  if (!batch?.class_ids.includes(sessionId)) notFound();
  return <TeachClass courseId={batch.course_id} sessionId={sessionId} base={`/instructor/batches/${batch.id}/classes`} />;
}
