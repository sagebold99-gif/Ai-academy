import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/seo";

// "Add to home screen" on phones: the app's name and the Prompt Sail icon (docs/brand.md).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_NAME,
    short_name: "Ship AI",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#4F46E5",
    icons: [
      { src: "/brand/prompt-sail-tile-256.png", sizes: "256x256", type: "image/png" },
      { src: "/brand/prompt-sail-tile-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
