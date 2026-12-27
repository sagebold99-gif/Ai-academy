import { createHash, createHmac } from "node:crypto";

/**
 * AWS Signature V4 query signing ("presigned URL") for a GET, which is what Cloudflare R2's S3 API accepts.
 * No SDK: the algorithm is small and the test checks it against AWS's own published example.
 * https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
 */

const sha256hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (key: Buffer | string, s: string) => createHmac("sha256", key).update(s, "utf8").digest();

/** RFC 3986 encoding as SigV4 wants it: everything but A-Z a-z 0-9 - _ . ~ is %XX. */
export const awsEncode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export type PresignInput = {
  host: string; // e.g. <account>.r2.cloudflarestorage.com
  path: string; // e.g. /bucket/folder/file.mp4 (not yet encoded)
  region: string; // "auto" for R2
  accessKeyId: string;
  secretAccessKey: string;
  expiresSeconds: number; // 1 .. 604800
  now?: Date;
};

const amzDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function presignGet(i: PresignInput): string {
  const now = i.now ?? new Date();
  const stamp = amzDate(now); // 20130524T000000Z
  const day = stamp.slice(0, 8);
  const scope = `${day}/${i.region}/s3/aws4_request`;
  const uri = i.path.split("/").map(awsEncode).join("/");
  const params: [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${i.accessKeyId}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.floor(i.expiresSeconds))))],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const query = params
    .map(([k, v]) => [awsEncode(k), awsEncode(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonical = ["GET", uri, query, `host:${i.host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256hex(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${i.secretAccessKey}`, day), i.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", key).update(toSign, "utf8").digest("hex");
  return `https://${i.host}${uri}?${query}&X-Amz-Signature=${signature}`;
}
