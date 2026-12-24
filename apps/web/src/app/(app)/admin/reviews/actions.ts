"use server";
import { revalidatePath, updateTag } from "next/cache";
import { action, dbErrorMessage, LIMITS } from "@/lib/action";
import { CATALOG_TAG } from "@/lib/lms/catalog";
import { createClient } from "@/lib/supabase/server";
import { reviewDecideSchema } from "@/lib/validation/ops";

// review_admin_decide re-checks has_role('admin') in SQL and writes the audit row in the same transaction.
export const decideReview = action(
  { schema: reviewDecideSchema, roles: ["admin"], rateLimit: LIMITS.submit },
  async ({ reviewId, decision }) => {
    const supabase = await createClient();
    const { error } = await supabase.rpc("review_admin_decide", { _review: reviewId, _action: decision });
    if (error) return { status: "error", message: error.code === "P0002" && error.message ? error.message : dbErrorMessage(error) };
    updateTag(CATALOG_TAG); // course pages are cached
    revalidatePath("/admin/reviews");
    revalidatePath("/admin/inbox");
    revalidatePath("/admin");
    return { status: "ok", message: decision === "approve" ? "Approved. It shows on the course page." : "Hidden from the course page." };
  },
);
