import "server-only";
import { createClient } from "@/lib/supabase/server";

/** Columns anyone who can see the course may read. join_url/recording_url and the class notes are not granted; use live_session_links and live_class_room. */
export const LIVE_COLUMNS = "id, course_id, title, topic, description, starts_at, duration_minutes, provider, status" as const;

export const PROVIDER_LABEL: Record<string, string> = {
  google_meet: "Google Meet",
  zoom: "Zoom",
  youtube_live: "YouTube Live",
  jitsi: "Jitsi Meet",
  other: "Other",
};

export type LiveLinks = { join_url: string | null; join_opens_at: string; recording_url: string | null; cohort_only?: boolean };

export async function getLiveLinks(sessionId: string): Promise<LiveLinks | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("live_session_links", { _session_id: sessionId });
  if (error || !data) return null;
  return data as unknown as LiveLinks;
}

export function sessionEnds(s: { starts_at: string; duration_minutes: number }): Date {
  return new Date(new Date(s.starts_at).getTime() + s.duration_minutes * 60_000);
}

/** Current time in ms. Kept out of components so render stays pure (react-hooks/purity). */
export function nowMs(): number {
  return Date.now();
}
