import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { auditSearchSchema } from "@/lib/validation/admin";

export const metadata: Metadata = { title: "Audit log" };
const PAGE_SIZE = 50;

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  await requireRole(["admin"], "/admin/audit");
  const { action, page } = auditSearchSchema.parse(await searchParams);
  const supabase = await createClient();

  let query = supabase
    .from("audit_log")
    .select("*", { count: "estimated" })
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (action) query = action.includes(".") ? query.eq("action", action) : query.like("action", `${action}.%`);
  const [{ data: rows, count, error }, { data: chain }] = await Promise.all([query, supabase.rpc("verify_audit_chain")]);
  if (error) throw new Error("Failed to load audit log");
  const check = chain?.[0] ?? null;

  // Resolve actor emails in one round trip (admins can read all profiles under RLS).
  const actorIds = [...new Set((rows ?? []).map((r) => r.actor_id).filter((x): x is string => !!x))];
  const { data: actors } = actorIds.length
    ? await supabase.from("profiles").select("id, email").in("id", actorIds)
    : { data: [] as { id: string; email: string }[] };
  const emailOf = new Map((actors ?? []).map((a) => [a.id, a.email]));
  const hasMore = (count ?? 0) > page * PAGE_SIZE;
  const href = (p: number) => `/admin/audit?${new URLSearchParams({ ...(action && { action }), page: String(p) })}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
          <p className="text-sm text-muted-foreground">Append-only. Written by database triggers and admin RPCs, never by the client.</p>
          <p role="status" className={check?.ok ? "text-sm text-success" : "text-sm text-destructive"}>
            {!check
              ? "The hash chain could not be checked (the database update for it may not be applied yet)."
              : check.ok
                ? `Hash chain intact: ${check.rows_checked} entries checked. Newest hash ${check.head_hash?.slice(0, 16) ?? "none"}…`
                : `Hash chain broken at entry ${check.first_bad_seq}: an entry was changed or removed. See docs/security-hardening.md.`}
          </p>
        </div>
        <form className="flex gap-2">
          <Input name="action" defaultValue={action ?? ""} placeholder="e.g. role or role.granted" className="w-56" />
          <Button variant="secondary">Filter</Button>
        </form>
      </div>
      <Table>
        <THead><TR><TH>#</TH><TH>When (IST)</TH><TH>Actor</TH><TH>Action</TH><TH>Entity</TH><TH>Change</TH></TR></THead>
        <TBody>
          {(rows ?? []).length === 0 && <TR><TD colSpan={6} className="text-center text-muted-foreground">No entries.</TD></TR>}
          {(rows ?? []).map((r) => (
            <TR key={r.id}>
              <TD className="font-mono text-xs text-muted-foreground" title={r.row_hash ? `hash ${r.row_hash}` : undefined}>{r.chain_seq ?? "–"}</TD>
              <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.created_at)}</TD>
              <TD className="text-xs">{r.actor_id ? (emailOf.get(r.actor_id) ?? r.actor_id) : "system"}</TD>
              <TD><Badge variant="outline" className="font-mono">{r.action}</Badge></TD>
              <TD className="break-all font-mono text-xs">{r.entity_type}:{r.entity_id}</TD>
              <TD className="max-w-md">
                <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-muted-foreground">
                  {JSON.stringify({ ...(r.before ? { before: r.before } : {}), ...(r.after ? { after: r.after } : {}),
                    ...(r.metadata && Object.keys(r.metadata as object).length ? { meta: r.metadata } : {}) })}
                </pre>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <div className="flex justify-end gap-2">
        {page > 1 && <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={href(page - 1)}>Newer</Link>}
        {hasMore && <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={href(page + 1)}>Older</Link>}
      </div>
    </>
  );
}
