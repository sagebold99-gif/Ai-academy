"use client";
import { ActionButton } from "@/components/action-form";
import { Field, FormShell } from "@/components/form-shell";
import { Input, Textarea } from "@/components/ui/input";
import type { CampaignOccasion } from "@/lib/campaign-format";
import { deleteOccasion, saveCampaignTerms, saveOccasion, stopCampaign } from "./actions";

/** The discount and the days of a campaign that still waits for approval. Superadmin only (the database checks again). */
export function CampaignTermsForm({ id, percent, firstDay, lastDay }: { id: string; percent: number; firstDay: string; lastDay: string }) {
  return (
    <FormShell action={saveCampaignTerms} submitLabel="Save changes" size="sm" className="max-w-xl">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field name="percent" id={`percent-${id}`} label="Discount (%)" hint="5 to 10">
          <Input id={`percent-${id}`} name="percent" type="number" min={5} max={10} step={1} defaultValue={percent} required />
        </Field>
        <Field name="starts_on" id={`starts-${id}`} label="First day" hint="India time">
          <Input id={`starts-${id}`} name="starts_on" type="date" defaultValue={firstDay} required />
        </Field>
        <Field name="ends_on" id={`ends-${id}`} label="Last day" hint="At most 7 days in all">
          <Input id={`ends-${id}`} name="ends_on" type="date" defaultValue={lastDay} required />
        </Field>
      </div>
    </FormShell>
  );
}

export function StopCampaignButton({ id, name }: { id: string; name: string }) {
  return (
    <ActionButton action={stopCampaign} fields={{ id }} variant="destructive" size="sm" pendingText="Stopping…"
      confirm={`Stop ${name} now? Its code stops working at once and it can't be started again.`}>
      Stop now
    </ActionButton>
  );
}

/** One form for adding an occasion (no occasion given) and changing one. */
export function OccasionForm({ occasion }: { occasion?: CampaignOccasion }) {
  const key = occasion?.id ?? "new";
  return (
    <FormShell action={saveOccasion} submitLabel={occasion ? "Save" : "Add to the calendar"} size="sm" resetOnOk={!occasion} className="max-w-2xl">
      {occasion && <input type="hidden" name="id" value={occasion.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="name" id={`name-${key}`} label="Occasion" hint="3 to 60 characters, for example Teachers' Day" className="sm:col-span-2">
          <Input id={`name-${key}`} name="name" defaultValue={occasion?.name} minLength={3} maxLength={60} required />
        </Field>
        <Field name="starts_on" id={`starts-${key}`} label="First day of the offer" hint="India time">
          <Input id={`starts-${key}`} name="starts_on" type="date" defaultValue={occasion?.starts_on} required />
        </Field>
        <Field name="ends_on" id={`ends-${key}`} label="Last day of the offer" hint="At most 7 days in all">
          <Input id={`ends-${key}`} name="ends_on" type="date" defaultValue={occasion?.ends_on} required />
        </Field>
        <Field name="percent" id={`percent-${key}`} label="Discount (%)" hint="5 to 10">
          <Input id={`percent-${key}`} name="percent" type="number" min={5} max={10} step={1} defaultValue={occasion?.percent ?? 5} required />
        </Field>
        <Field name="note" id={`note-${key}`} label="Note for the agent" hint="Optional. What the occasion is about, in a line or two." className="sm:col-span-2">
          <Textarea id={`note-${key}`} name="note" defaultValue={occasion?.note ?? ""} maxLength={300} rows={2} className="min-h-16" />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="is_active" defaultChecked={occasion?.is_active ?? true} />
        <span>Switched on (the agent may propose it)</span>
      </label>
    </FormShell>
  );
}

export function DeleteOccasionButton({ id, name }: { id: string; name: string }) {
  return (
    <ActionButton action={deleteOccasion} fields={{ id }} variant="outline" size="sm" pendingText="Deleting…"
      confirm={`Delete ${name} from the calendar? A campaign already made from it stays.`}>
      Delete
    </ActionButton>
  );
}
