import "server-only";
import { createClient } from "@/lib/supabase/server";
import { LIVE_FILES_BUCKET, type LiveMaterial, type LiveRoom } from "./live-materials";

/**
 * Columns of one class for the class pages. Only columns granted to the API roles: links come from
 * live_session_links, notes from live_class_room, and audience is not readable directly (migration 20261226300000).
 */
export const CLASS_COLUMNS = "id, course_id, title, topic, description, starts_at, duration_minutes, provider, status" as const;

export type ClassRow = {
  id: string;
  course_id: string;
  title: string;
  topic: string | null;
  description: string | null;
  starts_at: string;
  duration_minutes: number;
  provider: string;
  status: string;
};

/** One class. Give `courseId` where the address names a course, so a class never opens under another one. */
export async function getClass(sessionId: string, courseId?: string): Promise<ClassRow | null> {
  const supabase = await createClient();
  const query = supabase.from("live_sessions").select(CLASS_COLUMNS).eq("id", sessionId);
  const { data } = await (courseId ? query.eq("course_id", courseId) : query).maybeSingle();
  return (data as ClassRow | null) ?? null;
}

/**
 * The class room: notes and materials the signed-in person may see (live_class_room checks), with short-lived
 * signed links for uploaded files. Null when they may not open the class.
 */
export async function getLiveRoom(sessionId: string): Promise<LiveRoom | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("live_class_room", { _session_id: sessionId });
  if (error || !data) return null;
  const room = data as unknown as LiveRoom;
  const paths = room.materials.map((m) => m.storage_path).filter((p): p is string => !!p);
  if (paths.length) {
    const { data: signed } = await supabase.storage.from(LIVE_FILES_BUCKET).createSignedUrls(paths, 60 * 60 * 3);
    const byPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl] as const));
    room.materials = room.materials.map((m): LiveMaterial => (m.storage_path ? { ...m, signed_url: byPath.get(m.storage_path) ?? null } : m));
  }
  return room;
}
