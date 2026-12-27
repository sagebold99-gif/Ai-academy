import { afterEach, describe, expect, it } from "vitest";
import { presignGet } from "@/lib/video/presign";
import { r2KeyFor, signedR2Link } from "@/lib/video/r2";

describe("presignGet (AWS SigV4 query signing)", () => {
  it("matches AWS's published example", () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html (Example: GET object)
    const url = presignGet({
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      region: "us-east-1",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      expiresSeconds: 86400,
      now: new Date("2013-05-24T00:00:00Z"),
    });
    expect(url).toContain("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
    expect(url.startsWith("https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256")).toBe(true);
  });
});

describe("R2 video links", () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  it("only treats addresses on the video domain as R2 objects", () => {
    expect(r2KeyFor("https://videos.shipaiacademy.com/fde/w1/intro.mp4")).toBe("fde/w1/intro.mp4");
    expect(r2KeyFor("https://videos.shipaiacademy.com/ml/a%20b.mp4")).toBe("ml/a b.mp4");
    expect(r2KeyFor("https://evil.example/fde/w1/intro.mp4")).toBeNull();
    expect(r2KeyFor("http://videos.shipaiacademy.com/x.mp4")).toBeNull();
    expect(r2KeyFor("https://videos.shipaiacademy.com/../secret")).toBe("secret"); // URL parsing drops the dots
    expect(r2KeyFor("https://videos.shipaiacademy.com/")).toBeNull();
    expect(r2KeyFor("dQw4w9WgXcQ")).toBeNull();
  });

  it("gives no link until the R2 key is set", () => {
    delete process.env.R2_ACCOUNT_ID;
    expect(signedR2Link("fde/w1/intro.mp4")).toBeNull();
  });

  it("signs a 10-minute link on the account's R2 endpoint", () => {
    process.env.R2_ACCOUNT_ID = "c9c7b53bbfc274af5555177b5fb937ae";
    process.env.R2_ACCESS_KEY_ID = "0123456789abcdef0123";
    process.env.R2_SECRET_ACCESS_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef";
    const url = new URL(signedR2Link("fde/w1/intro.mp4", 600, new Date("2026-12-27T00:00:00Z"))!);
    expect(url.host).toBe("c9c7b53bbfc274af5555177b5fb937ae.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/ai-academy-videos/fde/w1/intro.mp4");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(url.searchParams.get("X-Amz-Credential")).toBe("0123456789abcdef0123/20261227/auto/s3/aws4_request");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });
});
