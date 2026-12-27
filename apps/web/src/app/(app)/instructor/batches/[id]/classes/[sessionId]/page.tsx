import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClassPlan } from "@/components/live/class-plan";
import { requireRole } from "@/lib/auth/dal";
import { getBatch } from "@/lib/lms/batches";

export const metadata: Metadata = { title: "Prepare class · Batch" };

export default async function PrepareBatchClass({ params, searchParams }: PageProps<"/instructor/batches/[id]/classes/[sessionId]">) {
  const { id, sessionId } = await params;
  const { edit } = await searchParams;
  await requireRole(["instructor", "admin"], `/instructor/batches/${id}/classes/${sessionId}`);
  const batch = await getBatch(id);
  if (!batch?.class_ids.includes(sessionId)) notFound();
  const home = `/instructor/batches/${batch.id}`;
  return <ClassPlan courseId={batch.course_id} sessionId={sessionId} base={`${home}/classes`} back={{ href: home, label: batch.name }} editing={edit === "1"} />;
}
