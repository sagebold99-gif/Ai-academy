import { z } from "zod";
import { isProblem } from "@/lib/practice/problems";

/** Input of the coding profile (docs/coding-practice.md). The database checks all of it again. */

/** People paste the address of their profile page as often as the name, so take the name out of it. */
export function usernameFrom(v: string): string {
  const s = v.trim().replace(/^@/, "");
  if (!/^(https?:\/\/|www\.)/i.test(s)) return s;
  try {
    const last = new URL(s.startsWith("http") ? s : `https://${s}`).pathname.split("/").filter(Boolean).at(-1) ?? "";
    return decodeURIComponent(last);
  } catch {
    return s;
  }
}

const username = (re: RegExp, site: string) =>
  z.string().max(300).default("").transform(usernameFrom).pipe(z.string().refine((v) => v === "" || re.test(v), `That doesn't look like a ${site} username`));

export const CERTIFICATE_LINK = /^https:\/\/www\.hackerrank\.com\/certificates\/(iframe\/)?[A-Za-z0-9]{6,40}$/;

export const codingProfileSchema = z.object({
  codeforces: username(/^[A-Za-z0-9_.-]{3,24}$/, "Codeforces"),
  codewars: username(/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,49}$/, "Codewars"),
  hackerrank: username(/^[A-Za-z0-9_]{1,50}$/, "HackerRank"),
  leetcode: username(/^[A-Za-z0-9_-]{1,50}$/, "LeetCode"),
  certificates: z.string().max(2000).default("")
    .transform((v) => [...new Set(v.split(/\s+/).map((x) => x.split(/[?#]/)[0]!.replace(/\/$/, "")).filter(Boolean))])
    .pipe(z.array(z.string().regex(CERTIFICATE_LINK, "Use links that start with https://www.hackerrank.com/certificates/")).max(10, "At most 10 links")),
});

export const practiceDoneSchema = z.object({
  problem: z.string().refine(isProblem, "Unknown problem"),
  done: z.enum(["true", "false"]).transform((v) => v === "true"),
});

export const refreshStatsSchema = z.object({ force: z.enum(["true", "false"]).default("false").transform((v) => v === "true") });
export const deleteCodingProfileSchema = z.object({ confirm: z.literal("delete") });
