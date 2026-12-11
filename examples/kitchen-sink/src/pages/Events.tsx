// The events feed and webhook deliveries forwarded by `calmlens listen`.

import { useEffect, useState } from "react";
import { call } from "../api";
import { Action, Failure, Section, useConfig, useLoad } from "../ui";

interface FeedEvent {
  id: string;
  type: string;
  title: string;
  resource: { kind: string; id: string } | null;
  createdAt: number;
}
interface Delivery {
  id: string;
  type: string;
  title: string;
  test: boolean;
  receivedAt: number;
}

export function EventsPage() {
  const config = useConfig();
  const feed = useLoad(() => call<{ items: FeedEvent[]; nextCursor: string }>("/api/events"));
  const [deliveries, setDeliveries] = useState<{ events: Delivery[]; rejected: number } | null>(
    null,
  );
  useEffect(() => {
    // The receiver keeps deliveries in memory; poll it while the page is open.
    const load = () =>
      call<{ events: Delivery[]; rejected: number }>("/api/webhooks").then(setDeliveries);
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <Section
        title="Webhooks through calmlens listen"
        note={
          <>
            <code>calmlens listen --forward-to http://localhost:6416/api/webhooks/calmlens</code>{" "}
            reads the project's events and posts each one here signed like a webhook delivery, so
            the handler is built without a public URL. The server checks each signature with{" "}
            <code>parseWebhookEvent</code> and the shared <code>CALMLENS_WEBHOOK_SECRET</code>; the
            local launcher starts <code>listen</code> for you. Upload something, and its events
            arrive below.
          </>
        }
      >
        {config.webhooks ? null : (
          <p className="error">Set CALMLENS_WEBHOOK_SECRET (and run calmlens listen with it).</p>
        )}
        {deliveries ? (
          <>
            <p className="muted">
              {deliveries.events.length} verified, {deliveries.rejected} refused
            </p>
            <ul className="list" aria-label="Webhook deliveries">
              {deliveries.events.map((event) => (
                <li key={event.id}>
                  <code>{event.type}</code> <span>{event.title}</span>
                  <span className="muted">{new Date(event.receivedAt).toLocaleTimeString()}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </Section>
      <Section
        title="Events feed"
        note={
          <>
            <code>events.list({"{ since }"})</code> reads the last hour of project events, oldest
            first, without any webhook; keep <code>nextCursor</code> to read on from there.
          </>
        }
      >
        <Failure error={feed.error} />
        <Action label="Refresh" onRun={async () => feed.reload()} />
        <ul className="list" aria-label="Events feed">
          {feed.value?.items.map((event) => (
            <li key={event.id}>
              <code>{event.type}</code> <span>{event.title}</span>
              <span className="muted">{new Date(event.createdAt).toLocaleTimeString()}</span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
