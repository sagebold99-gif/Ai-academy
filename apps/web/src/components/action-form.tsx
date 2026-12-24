"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { idleState, type ActionState } from "@/lib/action-state";
import { cn } from "@/lib/utils";

type Props = {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  fields: Record<string, string>;
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
  buttonClassName?: string;
  variant?: React.ComponentProps<typeof SubmitButton>["variant"];
  size?: React.ComponentProps<typeof SubmitButton>["size"];
  /** When set, the browser asks this question first and nothing is sent unless the person confirms. */
  confirm?: string;
};

/** onSubmit handler that cancels the submit unless the person confirms `question`. */
export function confirmFirst(question?: string) {
  return question ? (e: React.FormEvent<HTMLFormElement>) => { if (!window.confirm(question)) e.preventDefault(); } : undefined;
}

/** One-button form bound to a server action, with inline error reporting. */
export function ActionButton({ action, fields, children, pendingText, className, buttonClassName, variant, size, confirm }: Props) {
  const [state, formAction] = useActionState(action, idleState);
  return (
    <form action={formAction} onSubmit={confirmFirst(confirm)} className={cn("flex flex-col gap-2", className)}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <SubmitButton variant={variant} size={size} pendingText={pendingText} className={buttonClassName}>{children}</SubmitButton>
      {state.status === "error" && <p role="alert" className="text-sm text-destructive">{state.message}</p>}
    </form>
  );
}
