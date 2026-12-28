/**
 * The academy's own social accounts, shown in the footer, on the contact page and in Google's structured data.
 * Add an account here only once it exists and Rishi has confirmed the address: a similar handle can be someone else's.
 * See docs/brand.md, "Social accounts".
 */
export type SocialLink = { name: string; handle: string; url: string };

export const SOCIAL_LINKS: readonly SocialLink[] = [
  { name: "YouTube", handle: "@shipaiacademy", url: "https://www.youtube.com/@shipaiacademy" },
];
