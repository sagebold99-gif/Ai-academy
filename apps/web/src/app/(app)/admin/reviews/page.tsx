import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/dal";
import type { AdminReview, ReviewStatus, ReviewStatusFilter } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { reviewStatusQuerySchema } from "@/lib/validation/ops";
import { decideReview } from "./actions";

export const metadata: Metadata = { title: "Course reviews" };

const TABS: { key: ReviewStatusFilter; label: string }[] = [
  { key: "pending", label: "Waiting" },
  { key: "approved", label: "Showing" },
  { key: "hidden", label: "Hidden" },
  { key: "all", label: "All" },
];
const STATUS: Record<ReviewStatus, string> = { pending: "Waiting", approved: "Showing", hidden: "Hidden" };

export default async function ReviewsPage({ searchParams }: PageProps<"/admin/reviews">) {
  await requireRole(["admin"], "/admin/reviews");
  const { status } = reviewStatusQuerySchema.parse(await searchParams);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("review_admin_list", { _status: status, _limit: 200 });
  const missing = error?.code === "PGRST202";
  if (error && !missing) throw new Error("Failed to load reviews");
  const reviews = (data ?? []) as AdminReview[];

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Course reviews</h1>
        <p className="text-sm text-muted-foreground">
          Learners who finished at least one lesson can rate a course. A review shows on the course page only after you
          approve it, and an edited review comes back here. Course pages show no rating at all until the first approval.
        </p>
      </div>
      {missing && (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            Reviews need the database update 20261224600000_trust_basics.sql. Run the db-migrate-prod workflow to add it.
          </CardContent>
        </Card>
      )}
      <div className="flex flex-wrap gap-2 text-sm">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "pending" ? "/admin/reviews" : `/admin/reviews?status=${t.key}`}
            className={t.key === status ? "rounded-md bg-accent px-3 py-1 font-medium" : "rounded-md px-3 py-1 text-muted-foreground hover:bg-accent/50"}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {!missing && reviews.length === 0 && (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            {status === "pending" ? "No reviews are waiting." : "Nothing here."}
          </CardContent>
        </Card>
      )}
      {reviews.map((r) => (
        <Card key={r.id}>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <CardTitle className="text-base">{r.course_title} · {"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</CardTitle>
              <Badge variant={r.status === "pending" ? "default" : "secondary"}>{STATUS[r.status]}</Badge>
            </div>
            <CardDescription>
              Shown as {r.author_label} · {r.email} · {formatDateTime(r.updated_at)}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p className="whitespace-pre-wrap">{r.body}</p>
            <div className="flex flex-wrap gap-2">
              {r.status !== "approved" && (
                <ActionButton action={decideReview} fields={{ reviewId: r.id, decision: "approve" }} size="sm" pendingText="Approving…">
                  Approve
                </ActionButton>
              )}
              {r.status !== "hidden" && (
                <ActionButton action={decideReview} fields={{ reviewId: r.id, decision: "hide" }} size="sm" variant="outline" pendingText="Hiding…">
                  Hide
                </ActionButton>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </>
  );
}
