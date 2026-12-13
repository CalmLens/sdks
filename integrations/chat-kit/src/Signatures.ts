import { createHmac, timingSafeEqual } from "node:crypto";

/** The lowercase hex HMAC-SHA256 of `body` keyed with `secret`, as platforms sign webhooks. */
export const hmacSha256Hex = (secret: string, body: Uint8Array | string): string =>
  createHmac("sha256", secret).update(body).digest("hex");

/** Compares two strings in constant time for equal lengths. */
export const constantTimeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
