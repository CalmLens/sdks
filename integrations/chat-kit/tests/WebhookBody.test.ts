import { expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { webhookBody } from "../src/WebhookBody.ts";

test("webhook limits apply to decoded bytes as well as the wire body", async () => {
  const request = (body: Uint8Array<ArrayBuffer>) =>
    new Request("https://example.test", { method: "POST", body });
  const raw = new Uint8Array(5 * 1024 * 1024 + 1);
  for (const compressed of [false, true]) {
    const result = await webhookBody(request(compressed ? gzipSync(raw) : raw), compressed);
    expect(result instanceof Response && result.status).toBe(413);
  }
  const malformed = await webhookBody(request(new Uint8Array([1, 2, 3])), true);
  expect(malformed instanceof Response && malformed.status).toBe(400);
});
