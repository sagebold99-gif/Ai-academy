import type { PlanItem } from "@/lib/database.types";
import { formatDate, formatTime } from "@/lib/locale";

// Admin > Weekly plan shows each fact once: what every slot of a channel shares goes in the channel's labels, and a
// day only says what is its own. Pure, so tests can cover it.

export type PlanSlot = {
  item: PlanItem;
  /** Set only when the channel's label can't say it for every slot. */
  time: string | null;
  kind: PlanItem["kind"] | null;
  status: string | null;
};
export type PlanDay = { label: string; slots: PlanSlot[] };
export type PlanChannel = {
  channel: PlanItem["channel"];
  /** The times this channel goes out, earliest first. */
  times: string[];
  /** The kind every slot shares, or null when it changes from slot to slot. */
  kind: PlanItem["kind"] | null;
  /** The live status every slot shares, or null when they differ or nothing has been made yet. */
  status: string | null;
  days: PlanDay[];
};

const CHANNEL_ORDER: PlanItem["channel"][] = ["video", "linkedin", "instagram"];

/** The one value they all have, or null. */
function same<T>(values: T[]): T | null {
  return values.length > 0 && values.every((v) => v === values[0]) ? values[0]! : null;
}

/** What a slot has to say for itself on the page, besides its day and time. */
export const hasOwnDetail = (s: PlanSlot) => Boolean(s.kind || s.status || s.item.fact_title || s.item.dropped || s.item.brief);

export function planChannels(items: PlanItem[], editable: boolean): PlanChannel[] {
  return CHANNEL_ORDER.flatMap((channel) => {
    const own = items.filter((i) => i.channel === channel).sort((a, b) => a.slot_at.localeCompare(b.slot_at));
    if (own.length === 0) return [];
    const minutes = new Map(own.map((i) => {
      const ist = new Date(Date.parse(i.slot_at) + 330 * 60_000);
      return [formatTime(i.slot_at), ist.getUTCHours() * 60 + ist.getUTCMinutes()] as const;
    }));
    const times = [...minutes].sort((a, b) => a[1] - b[1]).map(([t]) => t);
    const kind = same(own.map((i) => i.kind));
    const status = same(own.map((i) => i.live_status));
    const byDay = new Map<string, PlanItem[]>();
    for (const i of own) {
      const day = formatDate(i.slot_at, "dayOfWeek");
      byDay.set(day, [...(byDay.get(day) ?? []), i]);
    }
    const days = [...byDay].map(([label, list]): PlanDay => {
      const slots = list.map((item): PlanSlot => ({
        item, time: null, kind: kind ? null : item.kind, status: status ? null : item.live_status,
      }));
      // With one time a day the label says it. Otherwise a day names its times when they aren't the channel's usual
      // ones, when one of them has something to say, or when each needs its own Skip button.
      const named = times.length > 1 && (editable || list.length !== times.length || slots.some(hasOwnDetail));
      return { label, slots: named ? slots.map((s) => ({ ...s, time: formatTime(s.item.slot_at) })) : slots };
    });
    return [{ channel, times, kind, status, days }];
  });
}
