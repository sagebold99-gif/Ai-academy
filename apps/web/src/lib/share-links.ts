import { publicEnv } from "@/lib/env";

/** The site's own address, from NEXT_PUBLIC_SITE_URL (shipaiacademy.com in production). */
export const siteOrigin = () => publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");

/** Canonical address of a lesson. */
export const lessonUrl = (courseSlug: string, lessonSlug: string) => `${siteOrigin()}/learn/${courseSlug}/${lessonSlug}`;

/** Public page for a shared tutor answer. */
export const shareAnswerUrl = (token: string) => `${siteOrigin()}/share/answer/${token}`;
