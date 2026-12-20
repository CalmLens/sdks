import { expect, test } from "bun:test";
import { assetStatus, CalmLensServerClient, deliveryState } from "../src/server";

function clientFor(responses: object[]) {
  return new CalmLensServerClient({
    apiKey: "test",
    projectId: "project",
    fetch: async () => {
      const response = responses.shift();
      if (!response) throw Error("Unexpected poll");
      return Response.json({
        id: "asset",
        classification: { status: "completed", moderation: { decision: "allowed" } },
        ...response,
      });
    },
  });
}
test("a decision can precede the requested preview", async () => {
  const client = clientFor([
    { content: { status: "stored", rendered: {}, preview: null } },
    { content: { status: "stored", rendered: {}, preview: { width: 200 } } },
  ]);
  const asset = await client.assets.waitForDelivery({ assetId: "asset", resource: "preview" });
  expect(asset.content.preview).toMatchObject({ width: 200 });
  expect(assetStatus(asset)).toEqual({ decision: "allowed", isProcessing: false });
  expect(deliveryState(asset, "hls")).toBe("unknown");
});
test("an unavailable stream and removed content stop polling", async () => {
  for (const content of [
    { status: "stored", hls: { status: "unavailable" } },
    { status: "removed" },
  ]) {
    await expect(
      clientFor([{ content }]).assets.waitForDelivery({ assetId: "asset", resource: "hls" }),
    ).rejects.toMatchObject({ code: "asset/content-unavailable" });
  }
});
test("delivery waits respect the caller's shorter deadline", async () => {
  await expect(
    clientFor([{ content: { status: "stored", preview: null } }]).assets.waitForDelivery(
      { assetId: "asset", resource: "preview" },
      { deadlineMs: 40 },
    ),
  ).rejects.toMatchObject({ code: "sdk/timeout" });
});
