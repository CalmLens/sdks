import { describe, expect, test } from "bun:test";
import { createWebhookHeaders } from "calmlens/testing";
import { createWebhookReceiver } from "../server/webhooks";

const SECRET = "whsec_kitchen_sink_test";

const delivery = (id: string, type = "asset.allowed") =>
  JSON.stringify({
    id,
    projectId: "proj_kitchen",
    actor: null,
    type,
    severity: "info",
    title: "Asset allowed",
    description: null,
    resource: { kind: "asset", id: "asset_1", sequence: 1 },
    facts: [],
    createdAt: Date.now(),
  });

const post = async (body: string, secret: string) =>
  new Request("http://localhost/api/webhooks/calmlens", {
    method: "POST",
    headers: await createWebhookHeaders({
      secret,
      payload: body,
      deliveryId: `delivery-${Math.random()}`,
    }),
    body,
  });

describe("webhook receiver", () => {
  test("keeps a delivery signed with the secret", async () => {
    const receiver = createWebhookReceiver(SECRET);
    const response = await receiver.receive(await post(delivery("evt_1"), SECRET));
    expect(response.status).toBe(204);
    expect(receiver.log.events.map((event) => [event.id, event.type])).toEqual([
      ["evt_1", "asset.allowed"],
    ]);
    expect(receiver.log.rejected).toBe(0);
  });

  test("refuses a delivery signed with another secret", async () => {
    const receiver = createWebhookReceiver(SECRET);
    const response = await receiver.receive(await post(delivery("evt_2"), "whsec_someone_else"));
    expect(response.status).toBe(401);
    expect(receiver.log.events).toEqual([]);
    expect(receiver.log.rejected).toBe(1);
  });

  test("keeps only the newest deliveries, newest first", async () => {
    const receiver = createWebhookReceiver(SECRET, 2);
    for (const id of ["evt_a", "evt_b", "evt_c"]) {
      await receiver.receive(await post(delivery(id), SECRET));
    }
    expect(receiver.log.events.map((event) => event.id)).toEqual(["evt_c", "evt_b"]);
  });

  test("answers 503 without a secret", async () => {
    const receiver = createWebhookReceiver(undefined);
    const response = await receiver.receive(await post(delivery("evt_3"), SECRET));
    expect(response.status).toBe(503);
  });
});
