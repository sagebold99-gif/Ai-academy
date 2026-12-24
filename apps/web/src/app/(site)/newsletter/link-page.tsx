import { FormShell } from "@/components/form-shell";
import type { ActionState } from "@/lib/action-state";
import { newsletterLinkQuery } from "@/lib/validation/newsletter";

export type LinkPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * The confirm and unsubscribe pages share this: opening the link changes nothing (mail scanners open links too); the
 * button does it.
 */
export async function LinkForm({ searchParams, action, label, pendingText }: LinkPageProps & {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  label: string;
  pendingText: string;
}) {
  const { token } = newsletterLinkQuery.parse(await searchParams);
  if (!token) {
    return <p className="text-sm text-destructive">This link is not complete. Open it again from the email.</p>;
  }
  return (
    <FormShell action={action} submitLabel={label} pendingText={pendingText}>
      <input type="hidden" name="token" value={token} />
    </FormShell>
  );
}
