import { createClient } from "@supabase/supabase-js";

/** Video files: a private Supabase Storage bucket, reached only through short-lived signed links. */
export interface VideoStore {
  put(path: string, body: Buffer, contentType: "video/mp4" | "image/jpeg"): Promise<void>;
  /** A link Instagram can fetch; it expires after `seconds`. */
  signedUrl(path: string, seconds: number): Promise<string>;
  remove(paths: string[]): Promise<void>;
  /** The file itself (stage C3: YouTube takes the bytes, not a link). */
  get(path: string): Promise<Buffer>;
}

export const VIDEO_BUCKET = "content-videos";
export const videoPath = (id: string) => `videos/${id}/video.mp4`;
export const coverPath = (id: string) => `videos/${id}/cover.jpg`;

export function supabaseVideoStore(url: string, secretKey: string): VideoStore {
  const sb = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let ready = false;
  const ensure = async () => {
    if (ready) return;
    const { error } = await sb.storage.getBucket(VIDEO_BUCKET);
    if (error) {
      const created = await sb.storage.createBucket(VIDEO_BUCKET, {
        public: false, fileSizeLimit: "50MB", allowedMimeTypes: ["video/mp4", "image/jpeg"],
      });
      if (created.error && !/exists/i.test(created.error.message)) throw new Error("could not create the video bucket");
    }
    ready = true;
  };
  return {
    async put(path, body, contentType) {
      await ensure();
      const up = await sb.storage.from(VIDEO_BUCKET).upload(path, body, { contentType, upsert: true });
      if (up.error) throw new Error("video upload failed");
    },
    async signedUrl(path, seconds) {
      const signed = await sb.storage.from(VIDEO_BUCKET).createSignedUrl(path, seconds);
      if (signed.error || !signed.data?.signedUrl) throw new Error("could not sign the video link");
      return signed.data.signedUrl;
    },
    async get(path) {
      const r = await sb.storage.from(VIDEO_BUCKET).download(path);
      if (r.error || !r.data) throw new Error("could not read the video file");
      return Buffer.from(await r.data.arrayBuffer());
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const r = await sb.storage.from(VIDEO_BUCKET).remove(paths);
      if (r.error) throw new Error("could not delete video files");
    },
  };
}
