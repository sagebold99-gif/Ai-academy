import { describe, expect, it } from "vitest";
import { brandViewSchema, decidePostSchema, saveChannelSchema, saveFactSchema, saveProfileSchema, updatePostSchema } from "@/lib/validation/brand";

const id = "6a1b8b0e-6a56-4b3a-9d3f-1d2b3c4d5e6f";

describe("brand forms", () => {
  it("unknown view falls back to review", () => {
    expect(brandViewSchema.parse({ view: "everything" }).view).toBe("review");
  });

  it("post edit parses hashtags and rejects bad ones", () => {
    expect(updatePostSchema.parse({ postId: id, body: "A post that is long enough.", hashtags: "#AI, LearnAI" }).hashtags).toEqual(["AI", "LearnAI"]);
    expect(updatePostSchema.safeParse({ postId: id, body: "A post that is long enough.", hashtags: "#A-I" }).success).toBe(false);
  });

  it("only known decisions are accepted", () => {
    expect(decidePostSchema.safeParse({ postId: id, action: "publish" }).success).toBe(false);
    expect(decidePostSchema.parse({ postId: id, action: "redraft" }).note).toBe("");
  });

  it("schedule turns day checkboxes into weekdays and keeps Instagram's image on", () => {
    const v = saveChannelSchema.parse({ platform: "instagram", enabled: "on", day2: "on", day6: "on", postTime: "19:00", tokenExpiresOn: "" });
    expect(v.postDays).toEqual([2, 6]);
    expect(v.withImage).toBe(true);
    expect(v.enabled).toBe(true);
    expect(v.tokenExpiresOn).toBeUndefined();
    expect(saveChannelSchema.safeParse({ platform: "linkedin", postTime: "10:00" }).success).toBe(false);
  });

  it("profile needs https links and hex colours", () => {
    const base = { academyName: "AI Academy", audience: "Indian learners of AI", voice: "Friendly and clear.", brandColor: "#4F46E5" };
    expect(saveProfileSchema.parse({ ...base, bannedWords: "guaranteed job, get rich\nhype" }).bannedWords).toEqual(["guaranteed job", "get rich", "hype"]);
    expect(saveProfileSchema.safeParse({ ...base, websiteUrl: "http://x.in" }).success).toBe(false);
    expect(saveProfileSchema.safeParse({ ...base, brandColor: "blue" }).success).toBe(false);
    expect(saveProfileSchema.parse({ ...base }).autoApprove).toBe(false);
  });

  it("facts need real text and an https link if any", () => {
    expect(saveFactSchema.safeParse({ kind: "course", title: "Bootcamp", body: "Six weeks, live.", active: "true", linkUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(saveFactSchema.parse({ kind: "offer", title: "New year", body: "Ten percent off in January.", active: "false", linkUrl: "" }).active).toBe(false);
  });
});
