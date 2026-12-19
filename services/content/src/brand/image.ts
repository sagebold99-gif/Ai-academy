import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { brandCardSvg, CARD_LABEL, cardFooter, FACT_LABEL, type BrandFactKind, type BrandPostKind } from "@academy/shared/brand";

export type CardPost = { kind: BrandPostKind; fact_kind: string | null; image_headline: string | null; image_subline: string | null; body: string };

/** The card's SVG, from the same template the admin console previews. */
export function cardSvgFor(post: CardPost, profile: { academy_name: string; brand_color: string; website_url: string | null }): string {
  const label = post.kind === "fact" && post.fact_kind && post.fact_kind in FACT_LABEL
    ? FACT_LABEL[post.fact_kind as BrandFactKind]
    : CARD_LABEL[post.kind];
  return brandCardSvg({
    academyName: profile.academy_name,
    headline: post.image_headline || post.body.split("\n")[0]!.slice(0, 80),
    subline: post.image_subline,
    label,
    footer: cardFooter(profile.website_url),
    color: profile.brand_color,
  });
}

/** Instagram takes JPEG only. sRGB, under 8 MB. */
export async function renderJpeg(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: 72 }).flatten({ background: "#0f172a" }).jpeg({ quality: 88, chromaSubsampling: "4:2:0" }).toBuffer();
}

export interface ImageHost {
  /** Uploads the file and returns a short-lived public URL Instagram can fetch. */
  put(path: string, jpeg: Buffer): Promise<string>;
  remove(path: string): Promise<void>;
}

const BUCKET = "brand-images";

/** A private Supabase Storage bucket; files are reachable only by signed URLs that expire in an hour. */
export function supabaseImageHost(url: string, secretKey: string): ImageHost {
  const sb = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let ready = false;
  return {
    async put(path, jpeg) {
      if (!ready) {
        const { error } = await sb.storage.getBucket(BUCKET);
        if (error) {
          const created = await sb.storage.createBucket(BUCKET, { public: false, fileSizeLimit: "8MB", allowedMimeTypes: ["image/jpeg"] });
          if (created.error && !/exists/i.test(created.error.message)) throw new Error("could not create the image bucket");
        }
        ready = true;
      }
      const up = await sb.storage.from(BUCKET).upload(path, jpeg, { contentType: "image/jpeg", upsert: true });
      if (up.error) throw new Error("image upload failed");
      const signed = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
      if (signed.error || !signed.data?.signedUrl) throw new Error("could not sign the image link");
      return signed.data.signedUrl;
    },
    async remove(path) {
      await sb.storage.from(BUCKET).remove([path]);
    },
  };
}
