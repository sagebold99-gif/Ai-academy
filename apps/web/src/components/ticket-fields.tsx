"use client";
import { useId, useState } from "react";
import { DETAIL, DETAIL_MAX, KIND_DETAILS, KIND_LABEL, TICKET_KINDS, type TicketDetails, type TicketKind } from "@academy/shared/ticket";
import { FieldError, Input, Label, NativeSelect } from "@/components/ui/input";

type Errors = Record<string, string[] | undefined> | undefined;

/**
 * What the ticket is about and the details a person needs for that (docs/ticket-handover.md). `strict` (Ada's card): each
 * needed detail must be filled in or ticked "I don't have this". On the Help page they are only offered.
 */
export function TicketFields({ kind: first, details = {}, courses = [], strict = false, errors, compact = false }: {
  kind: TicketKind | ""; details?: TicketDetails; courses?: string[]; strict?: boolean; errors?: Errors; compact?: boolean;
}) {
  const id = useId();
  const [kind, setKind] = useState<TicketKind | "">(first);
  const [unknown, setUnknown] = useState<Record<string, boolean>>({});
  const small = compact ? "h-8 px-2.5 text-xs" : undefined;
  const label = compact ? "text-xs" : undefined;
  const spec = kind ? KIND_DETAILS[kind] : null;
  return (
    <>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-kind`} className={label}>What is it about?</Label>
        <NativeSelect id={`${id}-kind`} name="kind" value={kind} onChange={(e) => setKind(e.target.value as TicketKind | "")} className={small}>
          {!first && <option value="">Choose one (optional)</option>}
          {TICKET_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </NativeSelect>
      </div>
      {spec?.asks.map((k) => {
        const needed = strict && spec.needs.includes(k);
        const off = needed && unknown[k] === true;
        return (
          <div key={k} className="flex flex-col gap-1">
            <Label htmlFor={`${id}-${k}`} className={label}>
              {DETAIL[k].label}{needed ? "" : <span className="font-normal text-muted-foreground"> (optional)</span>}
            </Label>
            <Input id={`${id}-${k}`} name={`d_${k}`} defaultValue={details[k] ?? ""} maxLength={DETAIL_MAX} disabled={off} placeholder={DETAIL[k].hint}
              list={k === "course" && courses.length ? `${id}-courses` : undefined} aria-invalid={errors?.[`d_${k}`] ? true : undefined} className={small} />
            {needed && (
              <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <input type="checkbox" name={`u_${k}`} checked={off} onChange={(e) => setUnknown((u) => ({ ...u, [k]: e.target.checked }))} />
                I don&apos;t have this
              </label>
            )}
            <FieldError errors={off ? undefined : errors?.[`d_${k}`]} />
          </div>
        );
      })}
      {courses.length > 0 && <datalist id={`${id}-courses`}>{courses.map((c) => <option key={c} value={c} />)}</datalist>}
    </>
  );
}
