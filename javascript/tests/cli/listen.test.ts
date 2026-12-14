import { describe, expect, test } from "bun:test";
import {
  createLocalSigningSecret,
  type DeliveryRecord,
  deliverEvent,
  describeEventTypes,
  describeSigningSecret,
  type EventSource,
  formatForwardLine,
  forwardEvent,
  listen,
  unavailableWarning,
} from "../../src/cli/listen";
import { EXAMPLE_IDS, isId, newId } from "../../src/contract/Ids.js";
import { CalmLensError, verifyWebhookSignature } from "../../src/server";

const makeEvent = (id: string, type: "asset.uploaded" | "asset.allowed" | "asset.blocked") => ({
  id,
  projectId: EXAMPLE_IDS.proj,
  type,
  severity: "low" as const,
  title: "Asset allowed",
  description: null,
  resource: null,
  facts: [],
  createdAt: 1760000000000,
});

describe("calmlens listen", () => {
  test("forwards the event body signed like a real webhook delivery", async () => {
    const secret = createLocalSigningSecret();
    const event = makeEvent(EXAMPLE_IDS.evt, "asset.allowed");
    let received: { url: string; init: RequestInit } | undefined;
    const result = await forwardEvent(event, {
      forwardTo: "http://localhost:3000/api/webhooks/calmlens",
      secret,
      fetchImpl: async (url, init) => {
        received = { url: String(url), init: init as RequestInit };
        return new Response("ok", { status: 200 });
      },
    });

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(secret).toMatch(/^whsec_local_[0-9a-f]{48}$/);
    const headers = new Headers(received?.init.headers);
    const body = String(received?.init.body);
    expect(received?.url).toBe("http://localhost:3000/api/webhooks/calmlens");
    // A delivery carries the event exactly as the feed lists it.
    expect(JSON.parse(body)).toEqual(event);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("x-calmlens-delivery-attempt")).toBeNull();
    expect(isId(headers.get("x-calmlens-delivery"), "dlv")).toBe(true);
    const timestamp = headers.get("x-calmlens-timestamp");
    expect(timestamp).toMatch(/^\d+$/);
    expect(Math.abs(Number(timestamp) - Date.now() / 1000)).toBeLessThan(60);
    expect(headers.get("x-calmlens-signature")).toMatch(/^v1=[0-9a-f]{64}$/);
    expect(
      await verifyWebhookSignature({
        payload: body,
        signature: headers.get("x-calmlens-signature"),
        timestamp,
        secret,
      }),
    ).toBe(true);
  });

  test("reports handler errors and unreachable servers", async () => {
    const event = makeEvent(EXAMPLE_IDS.evt, "asset.blocked");
    const rejected = await forwardEvent(event, {
      forwardTo: "http://localhost:3000/hook",
      secret: "s",
      fetchImpl: async () => new Response("nope", { status: 401 }),
    });
    expect(rejected).toMatchObject({ ok: false, status: 401 });
    expect(formatForwardLine(event, rejected)).toContain("401 (handler returned an error)");

    const unreachable = await forwardEvent(event, {
      forwardTo: "http://localhost:3000/hook",
      secret: "s",
      fetchImpl: async () => {
        throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
      },
    });
    expect(unreachable).toMatchObject({ ok: false, error: "ECONNREFUSED" });
    expect(formatForwardLine(event, unreachable)).toContain("is your server running?");
  });

  test("retries failed deliveries as one delivery, signed again on each attempt", async () => {
    const secret = createLocalSigningSecret();
    const event = makeEvent(EXAMPLE_IDS.evt, "asset.allowed");
    const attempts: Headers[] = [];
    const responses = [
      () => {
        throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
      },
      () => new Response(null, { status: 503 }),
      () => new Response(null, { status: 429 }),
      () => new Response(null, { status: 204 }),
    ];
    const lines: string[] = [];
    const deliveries: DeliveryRecord[] = [];
    const result = await deliverEvent(event, {
      forwardTo: "http://localhost:3000/hook",
      secret,
      retryDelaysMs: [0, 0, 0, 0],
      log: (line) => lines.push(line),
      onDelivery: (delivery) => deliveries.push(delivery),
      fetchImpl: async (_url, init) => {
        const headers = new Headers(init?.headers);
        attempts.push(headers);
        expect(
          await verifyWebhookSignature({
            payload: String(init?.body),
            signature: headers.get("x-calmlens-signature"),
            timestamp: headers.get("x-calmlens-timestamp"),
            secret,
          }),
        ).toBe(true);
        return responses[attempts.length - 1]!();
      },
    });

    expect(result).toMatchObject({ ok: true, status: 204 });
    expect(attempts).toHaveLength(4);
    const deliveryIds = new Set(attempts.map((headers) => headers.get("x-calmlens-delivery")));
    expect(deliveryIds.size).toBe(1);
    expect(isId([...deliveryIds][0], "dlv")).toBe(true);
    expect(lines).toHaveLength(4);
    // listen --json prints one record per attempt.
    expect(
      deliveries.map(({ attempt, status, error, retryInMs, ok, deliveryId, eventId }) => ({
        attempt,
        status,
        error,
        retryInMs,
        ok,
        deliveryId,
        eventId,
      })),
    ).toEqual(
      [
        { status: null, error: "ECONNREFUSED", retryInMs: 0, ok: false },
        { status: 503, error: null, retryInMs: 0, ok: false },
        { status: 429, error: null, retryInMs: 0, ok: false },
        { status: 204, error: null, retryInMs: null, ok: true },
      ].map((expected, index) => ({
        attempt: index + 1,
        ...expected,
        deliveryId: [...deliveryIds][0],
        eventId: EXAMPLE_IDS.evt,
      })),
    );
  });

  test("doesn't retry responses a real delivery wouldn't retry, and gives up after the last attempt", async () => {
    const event = makeEvent(EXAMPLE_IDS.evt, "asset.blocked");
    for (const status of [301, 400, 401, 404]) {
      let calls = 0;
      const result = await deliverEvent(event, {
        forwardTo: "http://localhost:3000/hook",
        secret: "s",
        retryDelaysMs: [0, 0],
        log: () => {},
        fetchImpl: async () => {
          calls++;
          return new Response(null, { status });
        },
      });
      expect({ status: result.status, calls }).toEqual({ status, calls: 1 });
    }
    for (const status of [408, 425, 500, 502]) {
      let calls = 0;
      const result = await deliverEvent(event, {
        forwardTo: "http://localhost:3000/hook",
        secret: "s",
        retryDelaysMs: [0, 0],
        log: () => {},
        fetchImpl: async () => {
          calls++;
          return new Response(null, { status });
        },
      });
      expect({ status: result.status, calls }).toEqual({ status, calls: 3 });
    }
  });

  test("waits as long as a Retry-After header asks before retrying", async () => {
    const event = makeEvent(EXAMPLE_IDS.evt, "asset.allowed");
    const times: number[] = [];
    await deliverEvent(event, {
      forwardTo: "http://localhost:3000/hook",
      secret: "s",
      retryDelaysMs: [0],
      log: () => {},
      fetchImpl: async () => {
        times.push(Date.now());
        return times.length === 1
          ? new Response(null, { status: 429, headers: { "retry-after": "1" } })
          : new Response(null, { status: 200 });
      },
    });
    expect(times).toHaveLength(2);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(990);
  });

  test("stops retrying when listening stops", async () => {
    const controller = new AbortController();
    let calls = 0;
    const result = await deliverEvent(makeEvent(EXAMPLE_IDS.evt, "asset.allowed"), {
      forwardTo: "http://localhost:3000/hook",
      secret: "s",
      retryDelaysMs: [60_000, 60_000],
      signal: controller.signal,
      log: () => controller.abort(),
      fetchImpl: async () => {
        calls++;
        return new Response(null, { status: 500 });
      },
    });
    expect({ status: result.status, calls }).toEqual({ status: 500, calls: 1 });
  });

  test("starts from now, follows the cursor and filters event types", async () => {
    const calls: Array<{ cursor?: string; pageSize?: number; since?: number }> = [];
    const controller = new AbortController();
    const [uploadedId, allowedId] = [newId("evt"), newId("evt")];
    const pages = [
      { items: [], nextCursor: "c0", hasMore: false, excludedTypes: [] },
      {
        items: [makeEvent(uploadedId, "asset.uploaded"), makeEvent(allowedId, "asset.allowed")],
        nextCursor: "c1",
        hasMore: false,
        excludedTypes: [],
      },
    ];
    const client: EventSource = {
      events: {
        list: async (options) => {
          calls.push(options);
          const page = pages.shift();
          if (!page) {
            controller.abort();
            return {
              items: [],
              nextCursor: options.cursor ?? "",
              hasMore: false,
              excludedTypes: [],
            };
          }
          return page;
        },
      },
    };
    const forwarded: string[] = [];

    await listen({
      client,
      forwardTo: "http://localhost:3000/hook",
      secret: "s",
      eventTypes: ["asset.allowed"],
      intervalMs: 1,
      signal: controller.signal,
      log: () => {},
      fetchImpl: async (_url, init) => {
        forwarded.push(JSON.parse(String(init?.body)).id);
        return new Response(null, { status: 204 });
      },
    });

    expect(calls[0]).toEqual({ since: expect.any(Number) });
    expect(calls[1]).toEqual({ cursor: "c0", pageSize: 100 });
    expect(calls[2]).toEqual({ cursor: "c1", pageSize: 100 });
    expect(forwarded).toEqual([allowedId]);
  });

  test("forwards each resource's events in sequence order, wherever the feed lists them", async () => {
    const controller = new AbortController();
    const [first, other] = [newId("asset"), newId("asset")];
    const about = (assetId: string | null, sequence: number | null) => ({
      ...makeEvent(newId("evt"), "asset.allowed"),
      resource: assetId && sequence ? { kind: "asset" as const, id: assetId, sequence } : null,
    });
    // An event stored a moment late is listed after a newer one about the same asset.
    const later = about(first, 2);
    const unrelated = about(other, 1);
    const projectWide = about(null, null);
    const earlier = about(first, 1);
    const pages = [
      { items: [], nextCursor: "c0", hasMore: false, excludedTypes: [] },
      {
        items: [later, unrelated, projectWide, earlier],
        nextCursor: "c1",
        hasMore: false,
        excludedTypes: [],
      },
    ];
    const forwarded: string[] = [];
    await listen({
      client: {
        events: {
          list: async (options) => {
            const page = pages.shift();
            if (page) return page;
            controller.abort();
            return {
              items: [],
              nextCursor: options.cursor ?? "",
              hasMore: false,
              excludedTypes: [],
            };
          },
        },
      },
      forwardTo: "http://localhost:3000/hook",
      secret: "s",
      intervalMs: 1,
      signal: controller.signal,
      log: () => {},
      fetchImpl: async (_url, init) => {
        forwarded.push(JSON.parse(String(init?.body)).id);
        return new Response(null, { status: 204 });
      },
    });

    expect(forwarded).toEqual([earlier.id, unrelated.id, projectWide.id, later.id]);
  });

  test("reports the event types the key can't receive instead of silently skipping them", async () => {
    const excludedTypes = ["asset.review-requested", "api-key.created"] as const;
    const readyWith = async (eventTypes?: string[]) => {
      const controller = new AbortController();
      let ready: { unavailableTypes: string[] } | undefined;
      await listen({
        client: {
          events: {
            list: async () => {
              controller.abort();
              return {
                items: [],
                nextCursor: "c0",
                hasMore: false,
                excludedTypes: [...excludedTypes],
              };
            },
          },
        },
        forwardTo: "http://localhost:3000/hook",
        secret: "s",
        eventTypes,
        signal: controller.signal,
        log: () => {},
        onReady: (value) => {
          ready = value;
        },
      });
      return ready?.unavailableTypes;
    };

    // Everything requested: every excluded type is reported.
    expect(await readyWith()).toEqual(["asset.review-requested", "api-key.created"]);
    // A filter: only the requested types the key can't receive.
    expect(await readyWith(["asset.uploaded", "asset.review-requested"])).toEqual([
      "asset.review-requested",
    ]);
    expect(await readyWith(["asset.uploaded"])).toEqual([]);

    // The printed event types leave out those the key can't receive.
    const filtered = describeEventTypes(
      ["asset.uploaded", "asset.review-requested"],
      ["asset.review-requested"],
    );
    expect(filtered).toContain("asset.uploaded");
    expect(filtered).not.toContain("asset.review-requested");
    expect(describeEventTypes(undefined, ["asset.review-requested"])).not.toBe(
      describeEventTypes(undefined, []),
    );
    expect(unavailableWarning(["asset.review-requested"])).toContain("asset.review-requested");
  });

  test("stops on authentication errors instead of retrying", async () => {
    const client: EventSource = {
      events: {
        list: async () => {
          throw new CalmLensError({ id: "api-key/invalid" });
        },
      },
    };
    await expect(
      listen({ client, forwardTo: "http://localhost/hook", secret: "s", log: () => {} }),
    ).rejects.toMatchObject({ code: "api-key/invalid" });
  });

  test("describes where the webhook signing secret came from", () => {
    expect(describeSigningSecret({ fromFlag: true, fromEnv: false, secret: "s" })).toBe(
      "Signing with the secret passed to --secret.",
    );
    expect(describeSigningSecret({ fromFlag: true, fromEnv: true, secret: "s" })).toBe(
      "Signing with the secret passed to --secret.",
    );
    expect(describeSigningSecret({ fromFlag: false, fromEnv: true, secret: "s" })).toBe(
      "Signing with your CALMLENS_WEBHOOK_SECRET.",
    );
    expect(
      describeSigningSecret({ fromFlag: false, fromEnv: false, secret: "whsec_local_123" }),
    ).toContain("Signing secret: whsec_local_123");
  });
});
