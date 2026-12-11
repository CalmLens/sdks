// The webhook receiver: `calmlens listen` (or a real webhook connector) posts each project event
// here, signed with the connector's secret. Verified events are kept in memory for the Events page.

import { isTestWebhookEvent, parseWebhookEvent, type WebhookEventPayload } from "calmlens/server";

export interface ReceivedEvent {
  id: string;
  type: string;
  title: string;
  resource: WebhookEventPayload["resource"];
  facts: WebhookEventPayload["facts"];
  test: boolean;
  receivedAt: number;
}

export interface WebhookLog {
  events: ReceivedEvent[];
  rejected: number;
}

/** Keeps the newest `limit` verified events, newest first, and counts refused deliveries. */
export const createWebhookReceiver = (secret: string | undefined, limit = 50) => {
  const log: WebhookLog = { events: [], rejected: 0 };
  const receive = async (request: Request): Promise<Response> => {
    if (!secret) return Response.json({ code: "webhooks/not-configured" }, { status: 503 });
    // The raw body: verifying parsed and re-serialised JSON could change the signed bytes.
    const payload = await request.text();
    let event: WebhookEventPayload;
    try {
      event = await parseWebhookEvent({ payload, headers: request.headers, secret });
    } catch {
      log.rejected++;
      return new Response(null, { status: 401 });
    }
    log.events.unshift({
      id: event.id,
      type: event.type,
      title: event.title ?? event.type,
      resource: event.resource,
      facts: event.facts,
      test: isTestWebhookEvent(event),
      receivedAt: Date.now(),
    });
    log.events.length = Math.min(log.events.length, limit);
    return new Response(null, { status: 204 });
  };
  return { log, receive };
};
