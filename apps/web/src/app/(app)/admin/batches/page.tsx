import type { Metadata } from "next";
import { BatchesNotReady, BatchOverview } from "@/components/batches/batch-parts";
import { Panel } from "@/components/ui/panel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import { istDay } from "@/lib/campaign-format";
import { batchesNotReady, batchRpc, getBatches } from "@/lib/lms/batches";
import { nowMs } from "@/lib/lms/live";
import { plural } from "@/lib/utils";
import { BatchForm } from "./forms";

export const metadata: Metadata = { title: "Student batches" };

export default async function AdminBatches() {
  await requireRole(["admin"], "/admin/batches");
  const [batches, { data: options, error }] = await Promise.all([getBatches(), batchRpc("admin_batch_options", {})]);
  if (error && !batchesNotReady(error)) throw new Error("Failed to load batches");
  // Only courses that are run in batches or sell a live cohort: a self-paced course's students need no batch.
  const withBatch = new Set((batches ?? []).map((b) => b.course_id));
  const unplaced = (options?.courses ?? []).filter((c) => c.unplaced_cohort > 0 || (c.unplaced > 0 && withBatch.has(c.id)));

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student batches</h1>
        <p className="text-sm text-muted-foreground">
          A batch is a group of students taking one course together. Putting someone in a batch doesn&apos;t change what they bought.
        </p>
      </div>

      {batches === null || !options ? <BatchesNotReady /> : (
        <>
          <Panel title="New batch" hint="Pick the course, dates, seats and instructor. You add students next.">
            <BatchForm options={options} />
          </Panel>

          {unplaced.length > 0 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Not in a batch yet</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y divide-border text-sm">
                  {unplaced.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                      <span>{c.title}</span>
                      <span className="text-muted-foreground">
                        {plural(c.unplaced, "student")}{c.unplaced_cohort > 0 ? `, ${c.unplaced_cohort} on the live cohort` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {batches.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No batches yet. Create the first one above.</p>
          ) : (
            <BatchOverview batches={batches} today={istDay(nowMs())} base="/admin/batches" />
          )}
        </>
      )}
    </>
  );
}
